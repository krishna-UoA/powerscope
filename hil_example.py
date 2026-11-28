#!/usr/bin/env python3
"""Control PowerScope from a script over its hardware-in-the-loop link.

PowerScope connects to this program as if it were a Raspberry Pi bridge.
It then runs a scripted switching sequence and saves the telemetry PowerScope streams back.

  pip install websockets
  python3 hil_example.py                # then in PowerScope: Hardware -> Raspberry Pi / bridge
                                        # -> ws://localhost:8765 -> Connect
Use the offline copy of index.html (opened from disk) so the page may reach ws://localhost.
"""
import asyncio
import csv
import websockets

# IEEE 9-bus: point 2 = line 4-5, G2 = thermal unit at bus 2, bus 7 = 230 kV bus next to G2
SEQUENCE = [
    ("PING", 1),
    ("OPEN 2", 3),        # trip line 4-5
    ("LOAD 120", 3),      # raise system load to 120 %
    ("CLOSE 2", 3),       # restore the line
    ("TRIP G2", 3),       # lose the 163 MW unit
    ("RESTORE G2", 3),
    ("FAULT 7", 3),       # three-phase fault at bus 7 (opens the fault study)
    ("RESET", 2),         # back to the default case
]


async def session(ws, *_):
    rows = []

    async def listen():
        async for msg in ws:
            for line in str(msg).splitlines():
                if line.startswith("T "):
                    f = dict(p.split("=", 1) for p in line[2:].split() if "=" in p)
                    rows.append([cmd_now[0], f.get("L"), f.get("V"), f.get("B"), f.get("G")])
                else:
                    print("<-", line)

    cmd_now = ["(start)"]
    task = asyncio.create_task(listen())
    await ws.send("INFO ScriptedController 1.0")
    await asyncio.sleep(1)
    for cmd, wait in SEQUENCE:
        print("->", cmd)
        cmd_now[0] = cmd
        await ws.send(cmd)
        await asyncio.sleep(wait)
    task.cancel()
    with open("hil_run.csv", "w", newline="") as fh:
        w = csv.writer(fh)
        w.writerow(["after_command", "load_pct", "V_pu_per_bus", "breakers", "generators"])
        w.writerows(rows)
    print(f"Saved {len(rows)} telemetry frames to hil_run.csv")


async def main():
    async with websockets.serve(session, "0.0.0.0", 8765):
        print("Waiting for PowerScope on ws://localhost:8765 (Hardware -> Raspberry Pi / bridge -> Connect)")
        await asyncio.Future()


if __name__ == "__main__":
    asyncio.run(main())
