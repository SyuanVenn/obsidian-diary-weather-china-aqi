#!/usr/bin/env python3
"""Auxiliary walk-through of the P4.1 attempt-3 queue protocol.

This is NOT an implementation and does not read the repository. It encodes the
contract text in 4.7.4 (attempt 3) and the prior attempt-2 rule only to check
the concrete failure timelines the review is scoped to:

  A. a saveSettings queued while a rollback barrier saveData is pending;
  B. a saveCityChoice queued in that same window;
  C. a failed saveSettings write with a concurrent edit, then retry.

It also runs randomized schedules to look for silent loss of explicit intents
and for the claimed invariant that an entry never executes with
epochAtCall < committedBarrierEpoch when reservations are synchronous.
"""

from __future__ import annotations

import copy
import random
from dataclasses import dataclass, field


# --------------------------------------------------------------------------
# attempt 2 (rejected) protocol: diff against live, drop stale empty diffs
# --------------------------------------------------------------------------
@dataclass
class OldEntry:
    kind: str
    seq: int
    generation: int
    snapshot: dict
    changed: list
    payload: dict | None = None
    write_fails: bool = False
    result: str = "pending"  # pending | true | false | skipped


def old_walkthrough_t1() -> dict:
    live = {"cityCacheVersion": 1, "cityCacheBackup": {"x": 1}, "dateKey": "D0", "defaultCity": "A"}
    disk = copy.deepcopy(live)
    generation = 0
    q: list[OldEntry] = []

    # rollback barrier enqueued; generation increments only after commit
    q.append(OldEntry("barrier-rollback", 1, generation, copy.deepcopy(live), [], {}))

    # user edits dateKey in live then calls saveSettings
    live["dateKey"] = "D1"
    snapshot = copy.deepcopy(live)
    changed = [k for k in ("dateKey", "defaultCity") if snapshot.get(k) != live.get(k)]
    q.append(OldEntry("explicit-settings", 2, generation, snapshot, changed))

    # user selects city B; current callback applies the selection inside the queue,
    # so the enqueued snapshot does not contain it and there is no changed key
    live["defaultCity"] = "B"
    q.append(OldEntry("explicit-city", 3, generation, copy.deepcopy(live), [], {"alias": "B"}))

    for e in q:
        if e.kind == "barrier-rollback":
            disk["cityCacheVersion"] = 0
            disk["cityCacheBackup"] = None
            generation += 1
            e.result = "true"
        else:
            if e.generation < generation:
                if not e.changed:
                    e.result = "skipped"
                    continue
            disk.update(e.snapshot)
            if e.kind == "explicit-city":
                disk["defaultCity"] = e.payload["alias"]
            e.result = "true"
    return {
        "protocol": "attempt-2",
        "final_disk": disk,
        "results": [(e.seq, e.kind, e.result) for e in q],
        "dateKey_persisted": disk.get("dateKey") == "D1",
        "city_persisted": disk.get("defaultCity") == "B",
    }


# --------------------------------------------------------------------------
# attempt 3 (candidate) protocol
# --------------------------------------------------------------------------
USER_KEYS = {"dateKey", "theme", "defaultCity"}
CACHE_KEYS = {"cityCacheVersion", "cityCacheBackup", "cityCacheMarker"}


@dataclass
class Entry:
    kind: str
    seq: int
    epoch_at_call: int
    intent: dict = field(default_factory=dict)
    payload: dict | None = None
    owned: set = field(default_factory=set)
    version_at_call: int = 0
    write_fails: bool = False
    result: str = "pending"  # pending | true | false | skipped | conflict
    staged: dict = field(default_factory=dict)
    relies_on: dict = field(default_factory=dict)  # key -> source intent seq


class NewProtocol:
    def __init__(self, disk: dict, live: dict | None = None):
        self.last_committed = copy.deepcopy(disk)
        self.live = copy.deepcopy(disk if live is None else live)
        self.issued = 0
        self.committed = 0
        self.seq = 0
        self.queue: list[Entry] = []
        self.history: list[dict] = []

    def _reserve(self) -> tuple[int, int]:
        self.seq += 1
        return self.seq, self.issued

    def _projected_baseline(self) -> dict:
        base = copy.deepcopy(self.last_committed)
        for e in self.queue:  # seq order
            if e.result == "pending" and e.kind == "explicit-settings":
                for k, v in e.intent.items():
                    base[k] = v
        return base

    def save_settings(self, desired_user_fields: dict, write_fails: bool = False) -> Entry:
        seq, epoch = self._reserve()
        baseline = self._projected_baseline()
        patch = {}
        relies_on = {}
        for k, v in desired_user_fields.items():
            if k not in USER_KEYS:
                raise AssertionError(f"non-user key in saveSettings: {k}")
            if k not in baseline or baseline[k] != v:
                patch[k] = v
            elif baseline[k] != self.last_committed.get(k):
                # value comes from an unexecuted explicit intent, not from disk
                source = None
                for pe in self.queue:
                    if pe.kind == "explicit-settings" and pe.result == "pending" and pe.intent.get(k) == v:
                        source = pe.seq
                relies_on[k] = source
        e = Entry("explicit-settings", seq, epoch, intent=patch,
                  owned=set(patch), write_fails=write_fails, relies_on=relies_on)
        e.staged = {k: copy.deepcopy(v) for k, v in patch.items()}
        self.queue.append(e)
        return e

    def save_city(self, alias: str, set_as_default: bool, write_fails: bool = False) -> Entry:
        seq, epoch = self._reserve()
        payload = {"alias": alias, "setAsDefault": set_as_default}
        owned = {"cityCacheMarker"} | ({"defaultCity"} if set_as_default else set())
        e = Entry("explicit-city", seq, epoch, payload=payload, owned=owned,
                  version_at_call=self.live.get("settingsVersion", 0),
                  write_fails=write_fails)
        e.staged = {"cityCacheMarker": alias, **({"defaultCity": alias} if set_as_default else {})}
        self.queue.append(e)
        return e

    def rollback_barrier(self, write_fails: bool = False) -> Entry:
        # synchronous reservation: bump issued BEFORE reserving/queueing
        self.issued += 1
        seq, epoch = self._reserve()
        e = Entry("barrier-rollback", seq, epoch,
                  payload={"fromBackup": copy.deepcopy(self.last_committed.get("cityCacheBackup"))},
                  owned={"cityCacheVersion", "cityCacheBackup", "cityCacheMarker"},
                  write_fails=write_fails)
        self.queue.append(e)
        return e

    def auto_cache(self, marker: str, version_at_call: int, write_fails: bool = False) -> Entry:
        seq, epoch = self._reserve()
        e = Entry("auto-cache", seq, epoch, payload={"marker": marker},
                  owned={"cityCacheMarker"}, version_at_call=version_at_call,
                  write_fails=write_fails)
        e.staged = {"cityCacheMarker": marker}
        self.queue.append(e)
        return e

    def _apply(self, base: dict, e: Entry) -> dict:
        out = copy.deepcopy(base)
        if e.kind == "explicit-settings":
            for k, v in e.intent.items():
                out[k] = copy.deepcopy(v)
        elif e.kind == "explicit-city":
            out["cityCacheMarker"] = e.payload["alias"]
            if e.payload["setAsDefault"]:
                out["defaultCity"] = e.payload["alias"]
            # session rollback suppression keeps v0; otherwise a selection may write v1
            if out.get("cityCacheVersion") != 0:
                out["cityCacheVersion"] = 1
        elif e.kind == "barrier-rollback":
            out["cityCacheVersion"] = 0
            out["cityCacheBackup"] = None
            backup = e.payload.get("fromBackup")
            if isinstance(backup, dict):
                for k in ("cityCacheBackup",):
                    pass
            out["cityCacheMarker"] = None
        elif e.kind == "auto-cache":
            out["cityCacheMarker"] = e.payload["marker"]
        return out

    def _fail(self, e: Entry, base_before: dict) -> None:
        # (e): only owned keys whose live value still equals the staged value
        for k in e.owned:
            if k in self.live and k in e.staged and self.live[k] == e.staged[k]:
                if k in base_before:
                    self.live[k] = copy.deepcopy(base_before[k])
                else:
                    self.live.pop(k, None)
            else:
                # keep the newer live edit; it remains an explicit intent for retry
                pass

    def flush(self) -> None:
        while self.queue:
            e = self.queue.pop(0)
            base_before = copy.deepcopy(self.last_committed)
            if e.kind == "auto-cache":
                if e.epoch_at_call < self.committed and e.version_at_call != self.live.get("settingsVersion", 0):
                    e.result = "skipped"
                    self.history.append({"seq": e.seq, "kind": e.kind,
                                         "epochAtCall": e.epoch_at_call,
                                         "committed": self.committed, "result": "skipped"})
                    continue
            # invariant check: with synchronous reservations, committed can never
            # exceed epochAtCall when this entry executes
            assert self.committed <= e.epoch_at_call, (
                "committed advanced past epochAtCall for an entry that had not executed",
                e, self.committed,
            )
            if e.write_fails:
                self._fail(e, base_before)
                e.result = "false"
                self.history.append({"seq": e.seq, "kind": e.kind,
                                     "epochAtCall": e.epoch_at_call,
                                     "committed": self.committed, "result": "false"})
                continue
            new = self._apply(self.last_committed, e)
            # owned-keys enforcement: entry must not change keys outside owned
            changed = {k for k in set(new) | set(self.last_committed)
                       if new.get(k) != self.last_committed.get(k)}
            if e.kind == "barrier-rollback":
                allowed = e.owned
            else:
                allowed = e.owned
            illegal = changed - allowed
            if illegal:
                raise AssertionError(f"{e.kind} wrote non-owned keys: {illegal}")
            self.last_committed = new
            if e.kind == "barrier-rollback":
                self.committed = max(self.committed, e.epoch_at_call)
            if e.kind == "explicit-city" and e.payload["setAsDefault"]:
                self.live["defaultCity"] = e.payload["alias"]
            if e.kind in ("explicit-city", "auto-cache"):
                self.live["cityCacheMarker"] = e.payload["alias"] if e.kind == "explicit-city" else e.payload["marker"]
            e.result = "true"
            self.history.append({"seq": e.seq, "kind": e.kind,
                                 "epochAtCall": e.epoch_at_call,
                                 "committed": self.committed, "result": "true"})


def t1_new(with_city: bool = True, barrier_fails: bool = False, s_before_r: bool = False) -> dict:
    disk = {"cityCacheVersion": 1, "cityCacheBackup": {"legacy": 1},
            "dateKey": "D0", "defaultCity": "A", "theme": "T0"}
    p = NewProtocol(disk)
    if s_before_r:
        s = p.save_settings({"dateKey": "D1", "theme": "T0"})
        r = p.rollback_barrier(write_fails=barrier_fails)
        c = p.save_city("B", True) if with_city else None
    else:
        r = p.rollback_barrier(write_fails=barrier_fails)
        s = p.save_settings({"dateKey": "D1", "theme": "T0"})
        c = p.save_city("B", True) if with_city else None
    p.flush()
    return {
        "protocol": "attempt-3",
        "final_disk": p.last_committed,
        "results": [(e.seq, e.kind, e.result) for e in [s, r] + ([c] if c else [])],
        "dateKey_persisted": p.last_committed.get("dateKey") == "D1",
        "city_persisted": (not with_city) or p.last_committed.get("defaultCity") == "B",
        "v1_revived_after_successful_rollback": (
            not barrier_fails and p.last_committed.get("cityCacheVersion") != 0
        ),
        "barrier_failed": barrier_fails,
    }


def t2_new() -> dict:
    p = NewProtocol({"dateKey": "D0", "theme": "T0"})
    s1 = p.save_settings({"dateKey": "D1", "theme": "T0"}, write_fails=True)
    # while the write is failing, the user edits two keys
    p.live["dateKey"] = "D2"
    p.live["theme"] = "T1"
    # the failure handler runs (modelled at flush time after the edit)
    p.flush()
    s2 = p.save_settings({"dateKey": p.live["dateKey"], "theme": p.live["theme"]})
    p.flush()
    return {
        "final_disk": p.last_committed,
        "s1_result": s1.result,
        "s2_result": s2.result,
        "live_after_failure_and_retry": p.live,
        "new_edit_preserved": p.last_committed.get("dateKey") == "D2"
                              and p.last_committed.get("theme") == "T1",
    }


def randomized(trials: int = 20000, seed: int = 20261202) -> dict:
    rng = random.Random(seed)
    stats = {
        "trials": trials,
        "explicit_dropped": 0,
        "explicit_written_not_persisted": 0,
        "hollow_success_relying_on_failed_projection": 0,
        "hollow_success_examples": [],
        "stale_branch_executions": 0,
        "committed_gt_epoch_assertions": 0,
    }
    for _ in range(trials):
        disk = {"cityCacheVersion": 1, "cityCacheBackup": {"legacy": 1},
                "dateKey": "D0", "defaultCity": "A", "theme": "T0"}
        p = NewProtocol(disk)
        calls = []  # (kind, entry, requested value)
        # random interleaving of user saves, city selections, barriers, auto cache
        for _ in range(rng.randint(1, 12)):
            op = rng.choices(
                ["save", "city", "rollback", "auto"],
                weights=[5, 2, 2, 1],
            )[0]
            if op == "save":
                value = rng.choice(["D0", "D1", "D2"])
                theme = rng.choice(["T0", "T1"])
                e = p.save_settings({"dateKey": value, "theme": theme},
                                    write_fails=rng.random() < 0.2)
                calls.append(("save", e, {"dateKey": value, "theme": theme}))
                p.live["dateKey"] = value
                p.live["theme"] = theme
            elif op == "city":
                alias = rng.choice(["B", "C"])
                e = p.save_city(alias, rng.random() < 0.5,
                                write_fails=rng.random() < 0.2)
                calls.append(("city", e, {"defaultCity": alias,
                                          "cityCacheMarker": alias}))
            elif op == "rollback":
                e = p.rollback_barrier(write_fails=rng.random() < 0.2)
                calls.append(("rollback", e, {}))
            else:
                e = p.auto_cache(rng.choice(["B", "C"]),
                                 version_at_call=rng.choice([0, 1]),
                                 write_fails=rng.random() < 0.2)
                calls.append(("auto", e, {}))
        try:
            p.flush()
        except AssertionError:
            stats["committed_gt_epoch_assertions"] += 1
            continue
        for h in p.history:
            if h["committed"] > h["epochAtCall"]:
                stats["stale_branch_executions"] += 1
        # 1. explicit intents are never silently dropped
        for kind, e, _ in calls:
            if kind in ("save", "city") and e.result in ("skipped", "conflict"):
                stats["explicit_dropped"] += 1
        # 2. a non-empty explicit write that reported true is on disk unless a
        #    later successful entry owns the same key.
        for idx, (kind, e, requested) in enumerate(calls):
            if kind not in ("save", "city") or e.result != "true" or not e.owned:
                continue
            for k in e.owned:
                expected = requested[k]
                later_owner = False
                for kind2, e2, req2 in calls[idx + 1:]:
                    if e2.result == "true" and k in e2.owned:
                        later_owner = True
                        break
                if not later_owner and p.last_committed.get(k) != expected:
                    stats["explicit_written_not_persisted"] += 1
        # 3. a true result from an empty patch that leaned on an unexecuted
        #    projection is hollow if the source intent failed and the requested
        #    value was never written by a later successful explicit entry.
        for kind, e, requested in calls:
            if kind != "save" or e.result != "true" or e.intent:
                continue
            for k, source_seq in e.relies_on.items():
                if source_seq is None:
                    continue
                source = next((c[1] for c in calls if c[1].seq == source_seq), None)
                if source is not None and source.result == "true":
                    continue
                later_wrote = any(
                    kind2 in ("save", "city") and e2.result == "true"
                    and k in e2.owned and req2.get(k) == requested[k]
                    for kind2, e2, req2 in calls if e2.seq > e.seq
                )
                if not later_wrote:
                    stats["hollow_success_relying_on_failed_projection"] += 1
                    if len(stats["hollow_success_examples"]) < 5:
                        stats["hollow_success_examples"].append({
                            "seq": e.seq,
                            "source_seq": source_seq,
                            "source_result": source.result if source else None,
                            "requested": {k: requested[k]},
                            "final_disk": p.last_committed.get(k),
                        })
    return stats


if __name__ == "__main__":
    import json

    out = {
        "attempt2_original_failure": old_walkthrough_t1(),
        "attempt3_T1": t1_new(),
        "attempt3_T1_save_before_barrier": t1_new(s_before_r=True),
        "attempt3_T1_barrier_fails": t1_new(barrier_fails=True),
        "attempt3_T2": t2_new(),
        "randomized": randomized(),
    }
    print(json.dumps(out, ensure_ascii=False, indent=2, default=str))
