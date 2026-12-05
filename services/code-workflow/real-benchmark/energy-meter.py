import argparse
import ctypes
import json
import subprocess
import sys
import time
from pathlib import Path


class Meter:
    def __enter__(self):
        self.nvml = ctypes.CDLL("nvml.dll" if sys.platform == "win32" else "libnvidia-ml.so.1")
        self.check(self.nvml.nvmlInit_v2())
        count = ctypes.c_uint()
        try:
            self.check(self.nvml.nvmlDeviceGetCount_v2(ctypes.byref(count)))
            self.devices = []
            for index in range(count.value):
                handle = ctypes.c_void_p()
                uuid = ctypes.create_string_buffer(96)
                name = ctypes.create_string_buffer(128)
                self.check(self.nvml.nvmlDeviceGetHandleByIndex_v2(index, ctypes.byref(handle)))
                self.check(self.nvml.nvmlDeviceGetUUID(handle, uuid, len(uuid)))
                self.check(self.nvml.nvmlDeviceGetName(handle, name, len(name)))
                self.devices.append((handle, uuid.value.decode("ascii"), name.value.decode("utf-8")))
            if not self.devices:
                raise RuntimeError("No NVML devices")
            self.snapshot()
            return self
        except Exception:
            self.nvml.nvmlShutdown()
            raise

    @staticmethod
    def check(status):
        if status != 0:
            raise RuntimeError(f"NVML measurement failed: {status}; do not replace missing measurements with estimates")

    def snapshot(self):
        records = {}
        for handle, uuid, name in self.devices:
            milli_joules = ctypes.c_ulonglong()
            self.check(self.nvml.nvmlDeviceGetTotalEnergyConsumption(handle, ctypes.byref(milli_joules)))
            records[uuid] = {"name": name, "millijoules": milli_joules.value}
        return time.monotonic_ns(), records

    def __exit__(self, *_):
        self.nvml.nvmlShutdown()


def measured(before, after):
    first, first_cards = before
    last, last_cards = after
    if first_cards.keys() != last_cards.keys() or last <= first:
        raise RuntimeError("NVML device or clock discontinuity")
    differences = []
    for uuid, record in first_cards.items():
        delta = last_cards[uuid]["millijoules"] - record["millijoules"]
        if delta < 0:
            raise RuntimeError("NVML counter reset during measurement")
        differences.append({"uuid": uuid, "name": record["name"], "joules": delta / 1000})
    return {"seconds": (last - first) / 1_000_000_000, "devices": differences}


def count_receipts(path):
    if not path.is_file():
        return 0
    with path.open(encoding="utf-8") as source:
        return sum("arm" in json.loads(line) for line in source if line.strip())


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--arm", choices=("workflow", "mcp", "sequential"), required=True)
    parser.add_argument("--receipts", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--idle-seconds", type=int, default=15)
    parser.add_argument("command", nargs=argparse.REMAINDER)
    args = parser.parse_args()
    command = args.command[1:] if args.command and args.command[0] == "--" else args.command
    if not command or not 2 <= args.idle_seconds <= 60 or args.output.exists():
        parser.error("Expected a trusted host command, an unused output and 2–60 idle seconds")
    with Meter() as meter:
        idle_start = meter.snapshot()
        time.sleep(args.idle_seconds)
        idle = measured(idle_start, meter.snapshot())
        completed_before = count_receipts(args.receipts)
        start = meter.snapshot()
        child = subprocess.run(command, check=False)
        phase = measured(start, meter.snapshot())
        completed_after = count_receipts(args.receipts)
    record = {
        "method": "NVML total GPU energy counter", "arm": args.arm, "exit": child.returncode,
        "completedBefore": completed_before, "completedAfter": completed_after,
        "idle": idle, "phase": phase,
    }
    with args.output.open("x", encoding="utf-8") as output:
        json.dump(record, output, indent=2)
        output.write("\n")
    return child.returncode


if __name__ == "__main__":
    sys.exit(main())
