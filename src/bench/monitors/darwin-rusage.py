#!/usr/bin/env python3
"""Sample cumulative and peak process-tree resource metrics on macOS without sudo."""

import ctypes
import json
import select
import signal
import subprocess
import sys
import time


class RusageInfoV4(ctypes.Structure):
    _fields_ = [
        ("ri_uuid", ctypes.c_uint8 * 16),
        ("ri_user_time", ctypes.c_uint64),
        ("ri_system_time", ctypes.c_uint64),
        ("ri_pkg_idle_wkups", ctypes.c_uint64),
        ("ri_interrupt_wkups", ctypes.c_uint64),
        ("ri_pageins", ctypes.c_uint64),
        ("ri_wired_size", ctypes.c_uint64),
        ("ri_resident_size", ctypes.c_uint64),
        ("ri_phys_footprint", ctypes.c_uint64),
        ("ri_proc_start_abstime", ctypes.c_uint64),
        ("ri_proc_exit_abstime", ctypes.c_uint64),
        ("ri_child_user_time", ctypes.c_uint64),
        ("ri_child_system_time", ctypes.c_uint64),
        ("ri_child_pkg_idle_wkups", ctypes.c_uint64),
        ("ri_child_interrupt_wkups", ctypes.c_uint64),
        ("ri_child_pageins", ctypes.c_uint64),
        ("ri_child_elapsed_abstime", ctypes.c_uint64),
        ("ri_diskio_bytesread", ctypes.c_uint64),
        ("ri_diskio_byteswritten", ctypes.c_uint64),
        ("ri_cpu_time_qos_default", ctypes.c_uint64),
        ("ri_cpu_time_qos_maintenance", ctypes.c_uint64),
        ("ri_cpu_time_qos_background", ctypes.c_uint64),
        ("ri_cpu_time_qos_utility", ctypes.c_uint64),
        ("ri_cpu_time_qos_legacy", ctypes.c_uint64),
        ("ri_cpu_time_qos_user_initiated", ctypes.c_uint64),
        ("ri_cpu_time_qos_user_interactive", ctypes.c_uint64),
        ("ri_billed_system_time", ctypes.c_uint64),
        ("ri_serviced_system_time", ctypes.c_uint64),
        ("ri_logical_writes", ctypes.c_uint64),
        ("ri_lifetime_max_phys_footprint", ctypes.c_uint64),
        ("ri_instructions", ctypes.c_uint64),
        ("ri_cycles", ctypes.c_uint64),
        ("ri_billed_energy", ctypes.c_uint64),
        ("ri_serviced_energy", ctypes.c_uint64),
        ("ri_interval_max_phys_footprint", ctypes.c_uint64),
        ("ri_runnable_time", ctypes.c_uint64),
    ]


class Timebase(ctypes.Structure):
    _fields_ = [("numer", ctypes.c_uint32), ("denom", ctypes.c_uint32)]


LIBC = ctypes.CDLL("/usr/lib/libSystem.B.dylib")
LIBC.proc_pid_rusage.argtypes = [ctypes.c_int, ctypes.c_int, ctypes.c_void_p]
LIBC.proc_pid_rusage.restype = ctypes.c_int

TB = Timebase()
LIBC.mach_timebase_info(ctypes.byref(TB))
TICK_TO_MS = (TB.numer / TB.denom) / 1e6


def get_descendants(root_pid: int):
    try:
        out = subprocess.check_output(
            ["ps", "-axo", "pid=,ppid="], text=True, stderr=subprocess.DEVNULL
        )
    except Exception:
        return [root_pid]

    children = {}
    alive = set()
    for line in out.splitlines():
        parts = line.split()
        if len(parts) != 2:
            continue
        try:
            pid = int(parts[0])
            ppid = int(parts[1])
        except ValueError:
            continue
        alive.add(pid)
        children.setdefault(ppid, []).append(pid)

    if root_pid not in alive:
        return []

    pids = []
    stack = [root_pid]
    seen = set()
    while stack:
        cur = stack.pop()
        if cur in seen:
            continue
        seen.add(cur)
        pids.append(cur)
        stack.extend(children.get(cur, ()))
    return pids


def query_pid(pid: int):
    info = RusageInfoV4()
    rc = LIBC.proc_pid_rusage(pid, 4, ctypes.byref(info))
    if rc != 0:
        return None
    return {
        "userMs": info.ri_user_time * TICK_TO_MS,
        "sysMs": info.ri_system_time * TICK_TO_MS,
        "physBytes": int(info.ri_phys_footprint),
        "rssBytes": int(info.ri_resident_size),
        "maxPhysBytes": int(info.ri_lifetime_max_phys_footprint),
        "logicalWritesBytes": int(info.ri_logical_writes),
        "diskReadBytes": int(info.ri_diskio_bytesread),
        "diskWriteBytes": int(info.ri_diskio_byteswritten),
        "pageins": int(info.ri_pageins),
    }


def main():
    if len(sys.argv) < 2:
        sys.stderr.write("Usage: darwin-rusage.py <root_pid> [interval_ms]\n")
        sys.exit(2)

    root_pid = int(sys.argv[1])
    interval_sec = (int(sys.argv[2]) if len(sys.argv) >= 3 else 250) / 1000.0

    stop = False

    def handle_sig(_signum, _frame):
        nonlocal stop
        stop = True

    signal.signal(signal.SIGTERM, handle_sig)
    signal.signal(signal.SIGINT, handle_sig)

    seen_pids = {}
    samples = []
    prev_wall_ms = None
    prev_cpu_ms = None

    def take_sample():
        nonlocal prev_wall_ms, prev_cpu_ms
        pids = get_descendants(root_pid)
        # Under load, ps can take longer than the sampling interval. Timestamp
        # the counter reads, otherwise that work is charged to the prior phase.
        now_ms = time.time_ns() // 1_000_000  # Same precision as Date.now().
        live_phys = 0
        live_rss = 0
        live_count = 0

        for pid in pids:
            row = query_pid(pid)
            if row is None:
                continue
            live_count += 1
            live_phys += row["physBytes"]
            live_rss += row["rssBytes"]
            prev = seen_pids.get(pid)
            if prev is None:
                seen_pids[pid] = row
            else:
                seen_pids[pid] = {
                    "userMs": max(prev["userMs"], row["userMs"]),
                    "sysMs": max(prev["sysMs"], row["sysMs"]),
                    "physBytes": row["physBytes"],
                    "rssBytes": row["rssBytes"],
                    "maxPhysBytes": max(prev["maxPhysBytes"], row["maxPhysBytes"]),
                    "logicalWritesBytes": max(prev["logicalWritesBytes"], row["logicalWritesBytes"]),
                    "diskReadBytes": max(prev["diskReadBytes"], row["diskReadBytes"]),
                    "diskWriteBytes": max(prev["diskWriteBytes"], row["diskWriteBytes"]),
                    "pageins": max(prev["pageins"], row["pageins"]),
                }

        cum_user = sum(v["userMs"] for v in seen_pids.values())
        cum_sys = sum(v["sysMs"] for v in seen_pids.values())
        cum_cpu = cum_user + cum_sys
        cum_logical_w = sum(v["logicalWritesBytes"] for v in seen_pids.values())
        cum_disk_r = sum(v["diskReadBytes"] for v in seen_pids.values())
        cum_disk_w = sum(v["diskWriteBytes"] for v in seen_pids.values())
        cum_pageins = sum(v["pageins"] for v in seen_pids.values())

        cpu_pct = None
        if prev_wall_ms is not None and now_ms > prev_wall_ms:
            cpu_pct = round((cum_cpu - prev_cpu_ms) / (now_ms - prev_wall_ms) * 100.0, 2)

        prev_wall_ms = now_ms
        prev_cpu_ms = cum_cpu

        samples.append(
            {
                "tEpochMs": now_ms,
                "livePids": live_count,
                "physFootprintBytes": live_phys,
                "rssBytes": live_rss,
                "cpuUserMs": round(cum_user, 2),
                "cpuSysMs": round(cum_sys, 2),
                "logicalWritesBytes": cum_logical_w,
                "diskReadBytes": cum_disk_r,
                "diskWriteBytes": cum_disk_w,
                "pageins": cum_pageins,
                "cpuPct": cpu_pct,
            }
        )

    take_sample()
    print("READY", flush=True)
    while not stop:
        rlist, _, _ = select.select([sys.stdin], [], [], interval_sec)
        if rlist:
            line = sys.stdin.readline()
            if not line or line.strip().upper() == "STOP":
                break
        take_sample()

    take_sample()

    totals = {
        "seenPidCount": len(seen_pids),
        "sampleCount": len(samples),
        "cpuUserMs": round(sum(v["userMs"] for v in seen_pids.values()), 2),
        "cpuSysMs": round(sum(v["sysMs"] for v in seen_pids.values()), 2),
        "cpuTotalMs": round(sum(v["userMs"] + v["sysMs"] for v in seen_pids.values()), 2),
        "peakPhysFootprintBytes": max((s["physFootprintBytes"] for s in samples), default=0),
        "peakRssBytes": max((s["rssBytes"] for s in samples), default=0),
        "sumLifetimeMaxPhysBytes": sum(v["maxPhysBytes"] for v in seen_pids.values()),
        "logicalWritesBytes": sum(v["logicalWritesBytes"] for v in seen_pids.values()),
        "diskReadBytes": sum(v["diskReadBytes"] for v in seen_pids.values()),
        "diskWriteBytes": sum(v["diskWriteBytes"] for v in seen_pids.values()),
        "pageins": sum(v["pageins"] for v in seen_pids.values()),
    }
    sys.stdout.write(json.dumps({"totals": totals, "samples": samples}) + "\n")
    sys.stdout.flush()


if __name__ == "__main__":
    main()
