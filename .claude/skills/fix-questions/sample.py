"""The sample of /fix-questions: how many mistakes are left, as a number. Draws live questions at random into sheets
of 30 for sample.js's checkers (who fix nothing), then counts their verdicts.

  python3 -I sample.py draw <bank> <work> [--size 300] [--seed N] [--before YYYY-MM-DD] [--since YYYY-MM-DD]
                                                          # <work>/sample/sheets/<n>.json
  python3 -I sample.py count <work>                                                       # the verdicts, and each fault
"""
import argparse
import collections
import glob
import json
import os
import random

p = argparse.ArgumentParser()
p.add_argument("do", choices=["draw", "count"])
p.add_argument("bank", nargs="?")
p.add_argument("work", nargs="?")
p.add_argument("--size", type=int, default=300)
p.add_argument("--seed", type=int, default=0)
p.add_argument("--before", default="", help="only questions added before this day (leave out a batch just added)")
p.add_argument("--since", default="", help="only questions added on this day or after (a batch just added)")
a = p.parse_args()
if a.do == "count":
    a.work = a.bank  # count takes only <work>

out = f"{a.work}/sample"
if a.do == "draw":
    pool = []
    for f in sorted(glob.glob(f"{a.bank}/questions/*.json")):
        for q in json.load(open(f)):
            if q.get("retired") or q["type"] == "clues":  # clues are never dealt
                continue
            if a.before and q.get("added", "") >= a.before:
                continue
            if a.since and q.get("added", "") < a.since:
                continue
            pool.append(q)
    picked = random.Random(a.seed).sample(pool, min(a.size, len(pool)))
    os.makedirs(f"{out}/sheets", exist_ok=True)
    os.makedirs(f"{out}/verdicts", exist_ok=True)
    n = 0
    for n, i in enumerate(range(0, len(picked), 30), 1):
        json.dump(picked[i : i + 30], open(f"{out}/sheets/{n}.json", "w"), ensure_ascii=False, indent=1)
    print(f"{len(picked)} of {len(pool)} live questions on {n} sheets (seed {a.seed})")
else:
    seen = collections.Counter()
    for f in sorted(glob.glob(f"{out}/verdicts/*.json")):
        for i, v in json.load(open(f)).items():
            seen[v["verdict"]] += 1
            if v["verdict"] != "ok":
                print(f"{i}  {v['verdict']}: {v['why']}")
    print(dict(seen))
