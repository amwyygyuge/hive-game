#!/usr/bin/env python3
"""Prepare LOCAL game-audio candidates from audio-production/sources/*.mp3.

Outputs (never public/, never music):
  audio-production/runtime/{sfx,ambience}/...ogg   Ogg Vorbis, mono, 44.1 kHz
  audio-production/masters/{sfx,ambience}/...wav   derived PCM24 mono (NOT original lossless masters;
                                                   the 24 kHz lossy MP3 sources cannot regain quality)
  audio-production/local-manifest.json             {loops:{}, effects:{}} for passing assets only
  --update-delivery                                rewrite delivery.json current-state keys; version/productionAttempts kept verbatim

Dependencies: ffmpeg + ffprobe (MP3 decode/resample, probing), rubberband CLI, Python packages
numpy, scipy, soundfile (libsndfile with Vorbis), pyloudnorm, pyrubberband.

    python3 scripts/prepare-local-audio.py [--update-delivery]
"""
import argparse, hashlib, json, re, subprocess, sys
from pathlib import Path

import numpy as np
import pyloudnorm as pyln
import pyrubberband as pyrb
import soundfile as sf
from scipy.signal import resample_poly

ROOT = Path(__file__).resolve().parent.parent
AP = ROOT / 'audio-production'
SR = 44100
AMB_FRAMES = 352800
AMB_OVERLAP = int(0.25 * SR)       # wrap crossfade length (extra stretched material)
RATE_MIN, RATE_MAX = 0.8, 1.25     # bounded time-stretch (rubberband rate)
SFX_CEILING_DBTP = -3.0            # attenuate hotter files to this true peak; never boost
AMB_LUFS_CEILING = -26.0           # attenuate hotter ambience to this; never boost
FOLD_LOSS_MAX_DB = 6.0             # stereo->mono cancellation gate
START_REL_DB, END_REL_DB, PREROLL_S = 45.0, 50.0, 0.002
VORBIS_QUALITY = 0.4
# Prompt says ONE event: re-attack after a deep gap means several events -> needs listening/edit.
SINGLE_EVENT = {'effects.gun.pistol', 'effects.quiet.pistol', 'effects.gun.smg', 'effects.quiet.smg',
                'effects.gun.pulse', 'effects.quiet.pulse', 'effects.step.metal', 'effects.step.concrete',
                'effects.step.slime', 'effects.countdown', 'effects.empty', 'effects.alert.corpseSpider',
                'effects.alert.mantis'}
PISTOL_EXCEPTION = '深层巢穴-手枪单发-候选01.mp3'
DATE = '2026-11-28'


def run(cmd):
    return subprocess.run(cmd, capture_output=True, check=True).stdout


def decode(path, channels):
    raw = run(['ffmpeg', '-v', 'error', '-i', str(path), '-f', 'f32le', '-ac', str(channels), '-ar', str(SR), '-'])
    x = np.frombuffer(raw, dtype='<f4').astype(np.float64)
    return x.reshape(-1, channels) if channels > 1 else x


def probe(path):
    j = json.loads(run(['ffprobe', '-v', 'error', '-select_streams', 'a:0', '-show_entries',
                        'stream=codec_name,sample_rate,channels,bit_rate:format=duration,size', '-of', 'json', str(path)]))
    s = j['streams'][0]
    return {'codec': s['codec_name'], 'sampleRate': int(s['sample_rate']), 'channels': int(s['channels']),
            'bitrate': int(s.get('bit_rate') or 0), 'durationSeconds': float(j['format']['duration']),
            'bytes': int(j['format']['size'])}


def db(x):
    return 20 * np.log10(np.maximum(x, 1e-9))


def frames_db(x, hop):
    n = len(x) // hop
    return db(np.sqrt((x[:n * hop].reshape(n, hop) ** 2).mean(1)))


def true_peak_db(x):
    return float(db(np.abs(resample_poly(x, 4, 1)).max()))


def parse_duration_ranges():
    """sfx path (relative to public/audio) -> (lo, hi) seconds, from AUDIO-GENERATION.md tables."""
    out = {}
    for line in (ROOT / 'AUDIO-GENERATION.md').read_text(encoding='utf-8').splitlines():
        c = [p.strip() for p in line.strip().strip('|').split('|')]
        if len(c) < 4 or not c[0].startswith('`sfx/'):
            continue
        m = re.match(r'^\**\s*([\d.]+)(?:\s*[–-]\s*([\d.]+))?\s*s\s*\**$', c[2])
        if m:
            lo = float(m.group(1))
            out[c[0].strip('`')] = (lo, float(m.group(2) or lo))
    return out


def fade(y, n_in, n_out):
    y = y.copy()
    if n_in > 1:
        y[:n_in] *= np.linspace(0.0, 1.0, n_in)
    if n_out > 1:
        y[-n_out:] *= 0.5 * (1 + np.cos(np.linspace(0, np.pi, n_out)))
    return y


def stretch(y, rate):
    return pyrb.time_stretch(y, SR, rate)


def fit(y, frames):
    """Fix stretch output length; tolerates only a few ms of rubberband rounding."""
    if abs(len(y) - frames) > 0.01 * SR:
        raise RuntimeError(f'stretch length off by {len(y) - frames} frames')
    return y[:frames] if len(y) >= frames else np.pad(y, (0, frames - len(y)))


def has_reattack(x):
    d = frames_db(x, int(0.002 * SR))
    pk = int(d.argmax())
    pkv = d[pk]
    gap = 0
    for v in d[pk + 1:]:
        if v < pkv - 40:
            gap += 1
        else:
            if gap >= 15 and v >= pkv - 25:
                return True
            gap = 0
    return False


class Preparer:
    def __init__(self):
        self.assets = json.loads((AP / 'asset-list.json').read_text(encoding='utf-8'))['assets']
        self.gen = json.loads((AP / 'generation-map-20261127.json').read_text(encoding='utf-8'))['nodes']
        self.ranges = parse_duration_ranges()
        self.records = []
        self.manifest = {'loops': {}, 'effects': {}}

    def source_of(self, aid):
        if aid == 'effects.gun.pistol':
            return AP / 'sources' / PISTOL_EXCEPTION
        hits = sorted((AP / 'sources').glob(f'{aid}｜*.mp3'))
        if len(hits) != 1:
            raise RuntimeError(f'{aid}: {len(hits)} source matches')
        return hits[0]

    def target_range(self, a):
        rel = a['file'].removeprefix('public/audio/')
        lo, hi = self.ranges[rel]
        if a.get('durationSeconds') is not None:
            tol = a.get('durationToleranceSeconds') or 0.0
            t = a['durationSeconds']
            return t - tol, t + tol, t
        return lo, hi, None

    def base_record(self, a, src):
        info = probe(src)
        return {
            'id': a['id'], 'category': a['category'], 'file': None, 'targetFile': a['file'],
            'runtimeFile': None, 'master': None, 'status': 'needs-edit',
            'model': 'seed-audio-1.0' if a['id'] == 'effects.gun.pistol' else None,
            'nodeId': self.gen.get(a['id']),
            'jobId': 'graph-1eda88efbdb341afb94cf9c425bc17b8' if a['id'] == 'effects.gun.pistol' else None,
            'prompt': None, 'seed': None,
            'source': {'file': f'audio-production/sources/{src.name}',
                       'sha256': hashlib.sha256(src.read_bytes()).hexdigest(), 'codec': info['codec'],
                       'sampleRate': info['sampleRate'], 'channels': info['channels'],
                       'bitrate': info['bitrate'], 'durationSeconds': round(info['durationSeconds'], 3),
                       'bytes': info['bytes']},
            'license': None, 'edits': [], 'codec': None, 'sampleRate': None, 'channels': None,
            'durationSeconds': None, 'frames': None, 'fileBytes': None, 'truePeakDbtp': None,
            'integratedLufs': None, 'loopChecked': False, 'loopAutomated': None, 'loopListened': False,
            'listened': False, 'notes': '',
        }

    def hold(self, rec, why, edits=None):
        rec['edits'] = edits or []
        rec['notes'] = 'Held back (not exported, not in local-manifest): ' + why
        self.records.append(rec)

    def export(self, rec, a, y):
        sub = a['master'].removeprefix('audio-production/')
        rt = a['file'].removeprefix('public/audio/')
        master = AP / sub
        runtime = AP / 'runtime' / rt
        master.parent.mkdir(parents=True, exist_ok=True)
        runtime.parent.mkdir(parents=True, exist_ok=True)
        sf.write(master, y, SR, format='WAV', subtype='PCM_24')
        sf.write(runtime, y, SR, format='OGG', subtype='VORBIS', compression_level=VORBIS_QUALITY)
        info = probe(runtime)
        dec = decode(runtime, 1)
        meter = pyln.Meter(SR)
        lufs = float(meter.integrated_loudness(dec)) if len(dec) >= int(0.4 * SR) else None
        rec.update({'runtimeFile': f'audio-production/runtime/{rt}', 'master': f'audio-production/masters/{sub.removeprefix("masters/")}',
                    'codec': info['codec'], 'sampleRate': info['sampleRate'], 'channels': info['channels'],
                    'durationSeconds': round(len(dec) / SR, 6), 'frames': len(dec), 'fileBytes': info['bytes'],
                    'truePeakDbtp': round(true_peak_db(dec), 2),
                    'integratedLufs': None if lufs is None or not np.isfinite(lufs) else round(lufs, 2)})
        return runtime, master, dec

    def drop(self, *paths):
        for p in paths:
            p.unlink(missing_ok=True)

    def sfx(self, a):
        aid = a['id']
        src = self.source_of(aid)
        rec = self.base_record(a, src)
        st = decode(src, 2)
        m = st.mean(1)
        rms_m, rms_st = np.sqrt((m ** 2).mean()), np.sqrt((st ** 2).mean())
        fold = float(db(rms_m) - db(rms_st))
        src_peak = float(db(np.abs(m).max()))
        if fold < -FOLD_LOSS_MAX_DB:
            return self.hold(rec, f'stereo-to-mono fold loses {abs(fold):.1f} dB (phase cancellation > {FOLD_LOSS_MAX_DB} dB); needs listening/edit.')

        d5 = frames_db(m, int(0.005 * SR))
        d1 = frames_db(m, int(0.001 * SR))
        pk = d5.max()
        s = max(0, int(np.argmax(d1 >= pk - START_REL_DB)) * int(0.001 * SR) - int(PREROLL_S * SR))
        e_idx = int(np.where(d5 >= pk - END_REL_DB)[0][-1])
        e = min(len(m), (e_idx + 2) * int(0.005 * SR))
        y = m[s:e]
        lo, hi, fixed = self.target_range(a)
        d = len(y) / SR
        edits = [f'decode MP3 {rec["source"]["sampleRate"]} Hz stereo -> 44100 Hz (ffmpeg), mono = (L+R)/2 (fold {fold:+.1f} dB)',
                 f'energy trim {s / SR * 1000:.0f}-{e / SR * 1000:.0f} ms of {len(m) / SR * 1000:.0f} ms (start: 1 ms RMS >= peak-{START_REL_DB:.0f} dB minus {PREROLL_S * 1000:.0f} ms; end: 5 ms RMS >= peak-{END_REL_DB:.0f} dB)']
        if aid in SINGLE_EVENT and has_reattack(y):
            return self.hold(rec, f'trimmed {d:.3f} s contains a re-attack after a >=30 ms deep gap for a single-event ID; needs listening/edit.', edits)
        if lo <= d <= hi:
            rate = 1.0
        else:
            margin = 0.0 if fixed is not None else min(0.02, 0.25 * (hi - lo))
            aim = fixed if fixed is not None else (hi - margin if d > hi else lo + margin)
            rate = d / aim
            if not RATE_MIN <= rate <= RATE_MAX:
                return self.hold(rec, f'trimmed duration {d:.3f} s vs target {lo:g}-{hi:g} s needs time-stretch rate {rate:.2f} outside {RATE_MIN}-{RATE_MAX}; selection/shortening edit required, synth fallback stays.', edits)
            y = fit(stretch(y, rate), round(aim * SR))
            edits.append(f'rubberband time-stretch rate {rate:.3f} (pitch preserved) to {len(y) / SR:.3f} s')
        y = fade(y, int(0.001 * SR), min(int(0.010 * SR), len(y) // 4))
        edits.append('1 ms fade-in, 10 ms cosine fade-out')
        tp = true_peak_db(y)
        gain = min(1.0, 10 ** ((SFX_CEILING_DBTP - tp) / 20))
        if gain < 1.0:
            y = y * gain
            edits.append(f'attenuated {db(gain):+.2f} dB so true peak is {SFX_CEILING_DBTP:g} dBTP (no boost, no limiter)')
        else:
            edits.append('no gain change (never boosted)')
        runtime, master, dec = self.export(rec, a, y)
        got = len(dec) / SR
        if not (lo - 0.001 <= got <= hi + 0.001) or rec['fileBytes'] > a['maxBytes'] or rec['codec'] != 'vorbis' \
                or rec['sampleRate'] != SR or rec['channels'] != 1:
            self.drop(runtime, master)
            rec.update({k: None for k in ('runtimeFile', 'master', 'codec', 'sampleRate', 'channels', 'durationSeconds', 'frames', 'fileBytes', 'truePeakDbtp', 'integratedLufs')})
            return self.hold(rec, f'decoded export failed numeric gate (duration {got:.3f} s, target {lo:g}-{hi:g} s, size/format).', edits)
        rec['status'] = 'needs-review'
        rec['edits'] = edits
        rec['notes'] = (f'Technical candidate only (numeric timing/format pass; NOT listened, license unknown). Source peak {src_peak:.1f} dBFS. '
                        'Source is a 24 kHz lossy MP3: transcoding/upsampling cannot restore lost quality; masters are derived, not original lossless. '
                        'Integrated LUFS is null below 0.4 s (BS.1770 gating undefined).')
        self.records.append(rec)
        self.manifest['effects'][aid.removeprefix('effects.')] = '/' + rec['runtimeFile']

    def ambience(self, a):
        aid = a['id']
        src = self.source_of(aid)
        rec = self.base_record(a, src)
        st = decode(src, 2)
        m = st.mean(1)
        fold = float(db(np.sqrt((m ** 2).mean())) - db(np.sqrt((st ** 2).mean())))
        if fold < -FOLD_LOSS_MAX_DB:
            return self.hold(rec, f'stereo-to-mono fold loses {abs(fold):.1f} dB; needs listening/edit.')
        d5 = frames_db(m, int(0.005 * SR))
        ref = float(np.median(d5[len(d5) // 4: 3 * len(d5) // 4]))
        d1 = frames_db(m, int(0.001 * SR))
        s = int(np.argmax(d1 >= ref - 15)) * int(0.001 * SR)
        e = (int(np.where(d5 >= ref - 12)[0][-1]) + 1) * int(0.005 * SR)
        seg = m[s:e]
        target = AMB_FRAMES + AMB_OVERLAP
        rate = len(seg) / target
        edits = [f'decode MP3 {rec["source"]["sampleRate"]} Hz stereo -> 44100 Hz (ffmpeg), mono = (L+R)/2 (fold {fold:+.1f} dB)',
                 f'removed generated silent head/fade tail: kept {s / SR:.3f}-{e / SR:.3f} s of {len(m) / SR:.3f} s (5 ms RMS >= median-12 dB at end, 1 ms >= median-15 dB at start)']
        if not RATE_MIN <= rate <= RATE_MAX:
            return self.hold(rec, f'needs stretch rate {rate:.2f} to reach {AMB_FRAMES} frames plus overlap; outside {RATE_MIN}-{RATE_MAX}.', edits)
        y = fit(stretch(seg, rate), target)
        edits.append(f'rubberband time-stretch rate {rate:.3f} (pitch preserved) to {target} frames ({AMB_OVERLAP} frames of overlap material)')
        t = np.linspace(0, np.pi / 2, AMB_OVERLAP)
        out = y[:AMB_FRAMES].copy()
        out[:AMB_OVERLAP] = y[:AMB_OVERLAP] * np.sin(t) + y[AMB_FRAMES:] * np.cos(t)
        edits.append(f'wrap seam: first {AMB_OVERLAP} frames equal-power crossfaded with the material that continues after the last frame; exactly {AMB_FRAMES} frames, no padding, no global fade')
        tp = true_peak_db(out)
        lufs = float(pyln.Meter(SR).integrated_loudness(out))
        att = min(0.0, AMB_LUFS_CEILING - lufs, SFX_CEILING_DBTP - tp)
        if att < 0:
            out = out * 10 ** (att / 20)
            edits.append(f'attenuated {att:+.2f} dB (LUFS ceiling {AMB_LUFS_CEILING:g}, never boosted)')
        else:
            edits.append('no gain change (never boosted)')
        runtime, master, dec = self.export(rec, a, out)
        w = int(0.25 * SR)
        diffs = np.abs(np.diff(dec))
        jump = float(abs(dec[0] - dec[-1]) / max(np.median(diffs), 1e-9))
        step = float(db(np.sqrt((dec[:w] ** 2).mean())) - db(np.sqrt((dec[-w:] ** 2).mean())))
        ok = rec['frames'] == AMB_FRAMES and rec['fileBytes'] <= a['maxBytes'] and rec['codec'] == 'vorbis' \
            and rec['sampleRate'] == SR and rec['channels'] == 1 and jump <= 10 and abs(step) <= 6
        rec['loopAutomated'] = {'checked': True, 'seamJumpOverMedianStep': round(jump, 2), 'edgeLevelStep250msDb': round(step, 2),
                                'gates': 'frames==352800, jump<=10x median sample step, |250 ms RMS step|<=6 dB', 'passed': bool(ok)}
        if not ok:
            self.drop(runtime, master)
            auto = rec['loopAutomated']
            rec.update({k: None for k in ('runtimeFile', 'master', 'codec', 'sampleRate', 'channels', 'durationSeconds', 'frames', 'fileBytes', 'truePeakDbtp', 'integratedLufs')})
            rec['loopAutomated'] = auto
            return self.hold(rec, f'decoded export failed loop/format gate ({auto}).', edits)
        rec['status'] = 'needs-review'
        rec['edits'] = edits
        rec['notes'] = ('Automated loop checks pass (exact frame count, seam sample jump, edge level); NOT listened (loopListened=false, loopChecked=false), license unknown. '
                        'Overlap crossfade can double a transient (e.g. drips) near the seam; judge by ear. '
                        f'Measured LUFS {rec["integratedLufs"]}; spec range is -32..-26 and quiet files are left quiet on purpose (no normalisation). '
                        'Source is 24 kHz lossy MP3: quality lost cannot be regained.')
        self.records.append(rec)
        self.manifest['loops'][aid.removeprefix('loops.')] = '/' + rec['runtimeFile']

    def music(self, a):
        src = self.source_of(a['id'])
        rec = self.base_record(a, src)
        s = rec['source']
        self.hold(rec, f'music not exported per user decision (unaccepted). Source is {s["durationSeconds"]} s, {s["sampleRate"]} Hz, '
                       f'{s["channels"]} ch {s["bitrate"] // 1000} kbps MP3 versus a required exact {a["expectedFrames"]}-frame 90 BPM four-bar stereo stem; '
                       'bar selection, loop alignment, stem isolation, key and tempo all need beat-grid editing and listening. Synth music stays.')

    def run(self):
        for a in self.assets:
            {'music': self.music, 'ambience': self.ambience}.get(a['category'], self.sfx)(a)
        (AP / 'local-manifest.json').write_text(json.dumps(self.manifest, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')

    def fragment(self):
        ok = [r for r in self.records if r['status'] == 'needs-review']
        missing = []
        for r in self.records:
            why = (f'Not in public/audio: local needs-review candidate at {r["runtimeFile"]} only (unlistened, license null); not accepted or deployed.'
                   if r['status'] == 'needs-review' else r['notes'])
            missing.append({'id': r['id'], 'file': r['targetFile'], 'reason': why})
        body = {
            'productionBlockers': [
                'No final OGG exists under public/audio; deployment is not authorised and nothing was copied there.',
                'Audio listening and license verification remain required for every asset; all license fields are null and every listened/loopListened flag is false.',
                'Sources are 24 kHz lossy MP3 (music: 44.1 kHz 256 kbps); WAV/OGG here are derived edits and cannot regain lost quality.',
                'Music stems were not exported (held back): sources are not exact 90 BPM four-bar stems and are not accepted.'],
            'historyNote': 'productionAttempts is preserved as the earlier record of the first pistol generation (its download failure is historical; the generation is now present as audio-production/sources/' + PISTOL_EXCEPTION + '). '
                           'The earlier "Not generated / agent_unavailable" missing reasons and ffmpeg-unavailable blocker described that attempt and have been replaced by the current state below.',
            'localPreparation': {
                'date': DATE, 'script': 'scripts/prepare-local-audio.py',
                'command': 'python3 scripts/prepare-local-audio.py --update-delivery',
                'dependencies': 'ffmpeg, ffprobe, rubberband CLI; python numpy, scipy, soundfile (libsndfile Vorbis), pyloudnorm, pyrubberband',
                'policy': {'trim': f'energy based: start 1 ms RMS >= peak-{START_REL_DB:.0f} dB (minus 2 ms), end 5 ms RMS >= peak-{END_REL_DB:.0f} dB',
                           'timeStretch': f'rubberband, only {RATE_MIN}-{RATE_MAX} rate, to reach documented duration', 'sfxCeilingDbtp': SFX_CEILING_DBTP,
                           'ambienceLufsCeiling': AMB_LUFS_CEILING, 'gain': 'attenuation only, relative levels preserved, no global peak normalisation/limiting',
                           'ambienceLoop': f'exactly {AMB_FRAMES} frames, {AMB_OVERLAP}-frame wrap crossfade, no padding'},
                'counts': {'sources': len(self.records), 'needsReview': len(ok), 'needsEdit': len(self.records) - len(ok),
                           'sfxNeedsReview': sum(r['category'] not in ('music', 'ambience') for r in ok),
                           'ambienceNeedsReview': sum(r['category'] == 'ambience' for r in ok), 'musicExported': 0},
                'caveat': 'needs-review means numeric timing/format candidate for local integration only; it is not acceptance and not an audio-perception judgement.'},
            'assets': self.records, 'missing': missing}
        return body


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--update-delivery', action='store_true')
    args = ap.parse_args()
    p = Preparer()
    p.run()
    ok = sum(r['status'] == 'needs-review' for r in p.records)
    print(f'{len(p.records)} sources, {ok} needs-review, {len(p.records) - ok} needs-edit; '
          f'{len(p.manifest["loops"])} loops, {len(p.manifest["effects"])} effects in local-manifest')
    if args.update_delivery:
        path = AP / 'delivery.json'
        old = json.loads(path.read_text(encoding='utf-8'))
        body = p.fragment()
        new = {'version': old['version'], 'productionAttempts': old['productionAttempts'], **body, 'rejected': old.get('rejected', [])}
        path.write_text(json.dumps(new, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')


if __name__ == '__main__':
    sys.exit(main())
