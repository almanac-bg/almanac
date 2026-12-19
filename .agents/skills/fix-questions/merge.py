"""Merge the checked chunks of /fix-questions into one batch for `almanac bank add`, their waivers with it.

  python3 -I merge.py <work> <bank> <chunk>…

Writes <work>/batch/<category>.json (the chunks' questions, changed and new), <work>/batch/retire.json,
<work>/batch/images/, and <work>/batch/waivers.json: the agreed waivers (each chunk's own waivers.json, in its folder
with its questions) that the bank doesn't have (none twice, none for a question the batch retires, none with one it
retires: of a waiver with several, the rest). `bank add -waivers` puts them into the bank with the questions, all or
nothing: a waiver written into the bank ahead of a new question is an error there (no such question), and the question
is refused without it. A waiver that isn't {id, rule, why}, with the other questions as a list in "with" and nothing
else, stops the merge before anything is written: with its "with" under another name it would go in as a waiver of all
the rule finds on its question.
The new questions are numbered again from the bank's next free id, in order, so the chunks' reserved ranges leave no
gaps (their waivers follow), and every date is the day it goes in (a run may pass midnight; a question the bank
changed on the day its chunk was checked is told as changed again by what it asks, not by its date). What the chunks
judged goes into <work>/judged.json, so the next work list doesn't judge it again: a chunk with no folder and its
checker's notes (<chunk>.md) had nothing to add and counts as judged; one with neither wasn't checked, and doesn't.
Prints the counts.
"""
import collections
import datetime
import json
import os
import re
import shutil
import sys

# What of a question isn't what it asks: internal/bank/add.go's notAsked, which bank add holds a change's dates to.
NOT_ASKED = {"id", "difficulty", "fact", "day", "on", "bg", "theme", "sources", "added", "changed", "updated",
             "checked", "checkedBy", "reviewBy", "retired", "retiredWhy", "replacedBy"}


def asked(q):
    """What a question asks, to tell a change of it from the same words typed again: the fields bank add reads as
    asked (add.go: askedOf, a picture by its file), without what bank fmt sets one way (spaces, three dots, dashes)
    and without a field left empty. Coarser than bank add's reading, never finer: what is the same there is the same
    here."""
    def plain(x):
        if isinstance(x, str):
            return re.sub(r"\s+", "", re.sub("[-–—]", "—", x.replace("...", "…")))
        if isinstance(x, list):
            return [plain(v) for v in x]
        if isinstance(x, dict):
            return {k: v for k, v in ((k, plain(v)) for k, v in x.items()) if v}
        return x
    out = {k: v for k, v in q.items() if k not in NOT_ASKED}
    if isinstance(out.get("image"), dict):
        out["image"] = out["image"].get("file")
    if isinstance(out.get("pictures"), list):
        out["pictures"] = [p.get("file") if isinstance(p, dict) else p for p in out["pictures"]]
    return plain(out)


if len(sys.argv) < 3:
    sys.exit(__doc__)
work, bank, chunks = sys.argv[1], sys.argv[2], sys.argv[3:]
out = f"{work}/batch"
shutil.rmtree(out, ignore_errors=True)
os.makedirs(out)
qs, retire, waivers, pictures, seen = collections.defaultdict(list), [], [], [], set()


def waiver(w, ch):
    """w if it is a waiver as the bank reads one, else the end of the merge, saying whose it is."""
    def text(x):
        return isinstance(x, str) and x.strip() != ""
    if not (isinstance(w, dict) and set(w) <= {"id", "rule", "with", "why"} and all(text(w.get(k)) for k in ("id", "rule", "why"))
            and ("with" not in w or isinstance(w["with"], list) and w["with"] and all(text(x) for x in w["with"]))):
        sys.exit(f"{ch}: waivers.json: not a waiver ({{id, rule, why}}, and the other questions as a list in \"with\"): "
                 + json.dumps(w, ensure_ascii=False))
    return w


judging = []  # the chunks a checker went through: what they judged isn't judged again
for ch in chunks:
    d = f"{work}/checked/{ch}"
    # Waivers beside the chunk (where they were kept before) would be passed over, with a folder or with none.
    if os.path.exists(f"{d}.waivers.json"):
        sys.exit(f"{ch}: its waivers are beside the chunk ({ch}.waivers.json): they go into its folder, "
                 f"checked/{ch}/waivers.json")
    if not os.path.isdir(d):
        # Nothing to add: every item kept (the checker's notes say so), or never checked (its items come up again).
        if os.path.exists(f"{d}.md"):
            judging.append(ch)
            print(f"{ch}: nothing to add")
        else:
            print(f"{ch}: not checked, left out")
        continue
    judging.append(ch)
    for f in sorted(os.listdir(d)):
        p = f"{d}/{f}"
        if f == "retire.json":
            retire += json.load(open(p))
        elif f == "waivers.json":
            listed = json.load(open(p))
            if not isinstance(listed, list):
                sys.exit(f"{ch}: waivers.json: not a list of waivers")
            waivers += [waiver(w, ch) for w in listed]
        elif f.endswith(".json"):
            for q in json.load(open(p)):
                if q["id"] in seen:
                    sys.exit(f"{q['id']} twice: {ch}")
                seen.add(q["id"])
                # Who checked it is bank add's to say (-checked-by), not what an agent wrote in.
                q.pop("checked", None)
                q.pop("checkedBy", None)
                qs[f[:-5]].append(q)
        elif f == "images":
            pictures += [(f"{p}/{im}", f"{out}/images/{im}") for im in os.listdir(p)]
# Every chunk is read and holds: from here on the batch is written.
if pictures:
    os.makedirs(f"{out}/images")
    for src, dst in pictures:
        shutil.copy2(src, dst)
# The bank's last number in each category (retired ones too): new ids follow it, one after another.
last, have = {}, {}
for f in os.listdir(f"{bank}/questions"):
    for q in json.load(open(f"{bank}/questions/{f}")):
        p_, n = q["id"].rsplit("-", 1)
        last[p_] = max(last.get(p_, 0), int(n))
        have[q["id"]] = q
# The dates are the day it goes in, which bank add checks, not the day an agent wrote it (a run can pass midnight):
# a change is updated today, and changed today if the agent changed what it asks; a new question is added today.
# The agent says it did by a date of its own in `changed` (its checker held it to bank add on the day it wrote,
# which is its `updated`). One date can't say it: the bank's own, when the bank's question was changed on that very
# day (an earlier run of the pass, before midnight). Only then, what the two ask is compared (asked).
# Today is Bulgaria's, as bank add's is (the game's day), whatever the zone of the machine.
try:
    import zoneinfo
    today = datetime.datetime.now(zoneinfo.ZoneInfo("Europe/Sofia")).date().isoformat()
except Exception:  # no zones on this machine: its own day
    today = datetime.date.today().isoformat()
for lst in qs.values():
    for q in lst:
        old = have.get(q["id"])
        wrote, q["updated"] = q.get("updated"), today
        if old is None:
            q["added"] = today
        elif q.get("changed") and (q["changed"] != old.get("changed") or
                                   q["changed"] == wrote != today and asked(q) != asked(old)):
            q["changed"] = today
renum = {}
for c, lst in qs.items():
    news = sorted((q for q in lst if int(q["id"].rsplit("-", 1)[1]) > last[q["id"].rsplit("-", 1)[0]]),
                  key=lambda q: int(q["id"].rsplit("-", 1)[1]))
    for q in news:
        p_ = q["id"].rsplit("-", 1)[0]
        last[p_] += 1
        renum[q["id"]] = f"{p_}-{last[p_]}"
        q["id"] = renum[q["id"]]
for r in retire:
    r["by"] = renum.get(r.get("by"), r.get("by"))
for w in waivers:
    w["id"] = renum.get(w["id"], w["id"])
    if w.get("with"):
        w["with"] = [renum.get(x, x) for x in w["with"]]
judged = json.load(open(f"{work}/judged.json")) if os.path.exists(f"{work}/judged.json") else {}
for ch in judging:
    for it in json.load(open(f"{work}/chunks/{ch}.json"))["items"]:
        judged.setdefault(it["id"], [])
        judged[it["id"]] = sorted(set(judged[it["id"]]) | {j.split(":")[0] for j in it["judge"]})
for new in renum.values():
    judged[new] = ["clues", "easy-picture", "false-fact"]
json.dump(judged, open(f"{work}/judged.json", "w"), ensure_ascii=False)
for c, lst in qs.items():
    json.dump(lst, open(f"{out}/{c}.json", "w"), ensure_ascii=False, indent=2)
if retire:
    json.dump(retire, open(f"{out}/retire.json", "w"), ensure_ascii=False, indent=2)
# What the bank waives already, and what this batch has taken so far, by question and rule: None for a waiver of all
# the rule finds on the question, else the other questions the waiver is with (bank add refuses one said again).
path = f"{bank}/waivers.json"
held = collections.defaultdict(list)
for x in json.load(open(path)) if os.path.exists(path) else []:
    held[(x["id"], x["rule"])].append(x.get("with") or None)
retired = {r["id"] for r in retire}
new = []
for w in waivers:
    k, there = (w["id"], w["rule"]), held[(w["id"], w["rule"])]
    others = [x for x in w.get("with") or [] if x not in retired]
    if w["id"] in retired:
        print(f"{w['id']}: {w['rule']}: waived and retired, the waiver left out")
    elif w.get("with") and not others:
        print(f"{w['id']}: {w['rule']}: waived with {', '.join(w['with'])}, retired here: the waiver left out")
    elif None in there:
        continue  # all the rule finds on it is waived already
    elif not others:
        if there:
            print(f"{w['id']}: {w['rule']}: waived whole, where it is waived with {', '.join(sum(there, []))} already: "
                  "left out (name the other question: with)")
            continue
        there.append(None)
        new.append({"id": w["id"], "rule": w["rule"], "why": w["why"]})
    else:
        fresh = [x for x in others if not any(x in h for h in there)]
        if fresh:
            there.append(fresh)
            new.append({"id": w["id"], "rule": w["rule"], "with": fresh, "why": w["why"]})
if new:
    with open(f"{out}/waivers.json", "w") as f:
        json.dump(new, f, ensure_ascii=False, indent=1)
        f.write("\n")
print(f"questions {sum(len(v) for v in qs.values())} ({len(renum)} new, numbered on), retired {len(retire)}, waivers {len(new)} new")
