"""ORBIT FORGE loud HD remaster (v20).
Rebuilds every clip in public/audio from the clean public-domain pad-mic stems (48 kHz, see CREDITS.md):
loops are level-flattened (circular, so seams stay seamless), EQ'd for phone speakers and desktop
(80-250 Hz body, 2-8 kHz crackle), mastered hot through a 4x-oversampled true-peak limiter, 320 kbps MP3.
Starship is built from scratch: SLS pad-mic body + Falcon Heavy pad-mic crackle stacked like a 33-engine
cluster + Merlin growl + deep pad rumble (the old thin Flight 13 recording is gone).
Usage: python3 scripts/audio/build_loud.py <stem dir>
"""
import subprocess, numpy as np, re, sys, wave, os
SR = 48000
S = sys.argv[1] if len(sys.argv) > 1 else '/workspace/orbit-forge-fix/audio-src'
O = os.path.join(os.path.dirname(__file__), '..', '..', 'public', 'audio')
TP_CEIL = -0.6          # dBTP after MP3 decode must stay <= this (target -0.5)

def rd(name):
    w = wave.open(f'{S}/hd_{name}.wav'); n = w.getnframes()
    return np.frombuffer(w.readframes(n), np.int16).reshape(-1, 2).astype(np.float64) / 32768.0

def ff(x, af, loop=False, sr_out=SR):
    """Run x (float stereo) through an ffmpeg filter chain. Loops are tiled 3x so filters wrap cleanly."""
    n = len(x); y = np.concatenate([x, x, x]) if loop else np.concatenate([x, np.zeros((SR // 2, 2))])
    p = subprocess.run(['ffmpeg', '-v', 'error', '-f', 'f64le', '-ar', str(SR), '-ac', '2', '-i', '-', '-af', af,
                        '-ar', str(sr_out), '-ac', '2', '-f', 'f64le', '-'], input=y.astype(np.float64).tobytes(), capture_output=True, check=True)
    z = np.frombuffer(p.stdout, np.float64).reshape(-1, 2)
    return z[n:2 * n].copy() if loop else z[:n].copy()

def lufs(x):
    if len(x) < SR: x = np.tile(x, (int(np.ceil(2 * SR / len(x))), 1))   # short clips: measure as a repeat
    p = subprocess.run(['ffmpeg', '-hide_banner', '-f', 'f64le', '-ar', str(SR), '-ac', '2', '-i', '-', '-af', 'ebur128=peak=true', '-f', 'null', '-'],
                       input=x.astype(np.float64).tobytes(), capture_output=True)
    e = p.stderr.decode()
    return float(re.findall(r'I:\s+(-?[\d.]+) LUFS', e)[-1]), float(re.findall(r'Peak:\s+(-?[\d.inf]+) dBFS', e)[-1])

def rms(x): return np.sqrt((x ** 2).mean() + 1e-20)
def unit(x): return x / rms(x)

def flatten(x, win=0.5, k=0.85):
    """Circular slow leveling: evens out dips in a loop without touching the seam."""
    e = (x ** 2).mean(1); n = int(SR * win); c = np.cumsum(np.concatenate([e[-n:], e, e[:n]]))
    m = np.sqrt((c[2 * n:] - c[:-2 * n])[:len(e)] / (2 * n) + 1e-12)
    g = (rms(x) / m) ** k; g = np.clip(g, 0.25, 4)
    return x * g[:, None]

def envelope(x, win=0.25):
    e = (x ** 2).mean(1); n = int(SR * win); c = np.cumsum(np.concatenate([np.zeros(n), e, np.zeros(n)]))
    m = np.sqrt((c[2 * n:] - c[:-2 * n])[:len(e)] / (2 * n))
    return np.clip(m / np.percentile(m, 90), 0, 1.2)

def swap(x): return x[:, ::-1].copy()
def tile(x, n): return np.tile(x, (int(np.ceil(n / len(x))), 1))[:n]
def fade(x, a=0.01, r=None):
    e = np.ones(len(x)); na = max(1, int(SR * a)); e[:na] = np.linspace(0, 1, na)
    if r: nr = int(SR * r); e[-nr:] = np.linspace(1, 0, nr) ** 2
    return x * e[:, None]
def loopxf(x, xf=1.2):
    n = int(SR * xf); body = x[:-n].copy(); t = np.linspace(0, np.pi / 2, n)[:, None]
    body[:n] = body[:n] * np.sin(t) + x[-n:] * np.cos(t); return body

# Speaker-translation EQ: tight sub, strong chest/body, de-mud, crisp crackle, airy top.
def eq(body=4, crack=4, mud=-2.5, sub=0):
    return (f'highpass=f=30:p=2,equalizer=f=60:t=q:w=1:g={sub},equalizer=f=120:t=q:w=0.9:g={body},'
            f'equalizer=f=420:t=q:w=1.1:g={mud},equalizer=f=3600:t=q:w=0.9:g={crack},lowpass=f=18500')

def master(x, target, name, loop=False, ceil=-0.9):
    g = 10 ** ((target - lufs(x)[0]) / 20)
    for _ in range(4):
        lim = f'aresample={SR * 4},alimiter=limit={10 ** (ceil / 20):.4f}:attack=1.5:release=80:asc=1:level=0:latency=1,aresample={SR}'
        y = ff(x * g, lim, loop=loop)
        L, _ = lufs(y); g *= 10 ** ((target - L) / 20)
        if abs(target - L) < 0.15: break
    tmp = f'/tmp/v20_{name}.wav'
    w = wave.open(tmp, 'w'); w.setnchannels(2); w.setsampwidth(3); w.setframerate(SR)
    q = np.clip(np.round(y * 8388607), -8388608, 8388607).astype(np.int32)
    w.writeframes(np.stack([(q >> s) & 255 for s in (0, 8, 16)], -1).astype(np.uint8).tobytes()); w.close()
    out = f'{O}/{name}.mp3'
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', tmp, '-c:a', 'libmp3lame', '-b:a', '320k', '-ar', str(SR), '-ac', '2', out], check=True)
    d = np.frombuffer(subprocess.run(['ffmpeg', '-v', 'error', '-i', out, '-f', 'f64le', '-ac', '2', '-ar', str(SR), '-'], capture_output=True).stdout, np.float64).reshape(-1, 2)
    L, tp = lufs(d)
    if tp > TP_CEIL and ceil > -3:
        return master(x, target, name, loop, ceil - (tp - TP_CEIL) - 0.1)
    print(f'{name:18s} {L:6.2f} LUFS  {tp:6.2f} dBTP  ceil {ceil:.2f}')
    return y

# ---------- stems ----------
f9r, fhr, svr, rum = (flatten(rd(n)) for n in ('f9-roar', 'fh-roar', 'saturn-roar', 'rumble'))
N = len(svr)
crack = unit(ff(fhr, 'highpass=f=900:p=2,equalizer=f=3000:t=q:w=1:g=2', loop=True))   # Merlin supersonic crackle
cl3 = unit(crack + swap(np.roll(crack, int(SR * 4.3), 0)) + 0.9 * np.roll(crack, int(SR * 9.1), 0))  # many-engine cluster
growl = unit(ff(f9r, 'highpass=f=140,lowpass=f=1300', loop=True))
body_sv = unit(ff(svr, eq(body=5, crack=0, mud=-3, sub=2), loop=True))
rum_u = unit(ff(rum, 'equalizer=f=90:t=q:w=1:g=3', loop=True))
f9body = unit(ff(f9r, 'lowpass=f=900', loop=True))

# ---------- Starship / Super Heavy (33 Raptors), from scratch ----------
ss = 1.0 * body_sv + 0.55 * rum_u + 0.62 * cl3 + 0.38 * np.roll(growl, int(SR * 2.7), 0)
ss = ff(ss, eq(body=3, crack=2.5, mud=-2, sub=1), loop=True)
master(ss, -8.5, 'starship-roar', loop=True)

svl = rd('saturn-liftoff'); e50 = np.sqrt(np.convolve((svl ** 2).mean(1), np.ones(2400) / 2400, 'same'))
on = int(np.argmax(e50 > 10 ** (-40 / 20))); seg = svl[max(0, on - int(SR * 0.4)): max(0, on - int(SR * 0.4)) + SR * 18]
env = envelope(seg)[:, None]; envc = np.clip(env * 1.15, 0, 1) ** 1.3
L = len(seg)
sl = unit(ff(seg, eq(body=5, crack=0, mud=-3, sub=2))) + 0.55 * tile(rum_u, L) * env + 0.65 * tile(cl3, L) * envc + 0.38 * tile(growl, L) * envc
sl = ff(sl, eq(body=3, crack=2.5, mud=-2, sub=1))
master(fade(sl, 0.005, 4), -9.3, 'starship-liftoff')

# ---------- Falcon 9 ----------
f9 = ff(f9r + 0.5 * rms(f9r) * np.roll(crack, int(SR * 1.9), 0), eq(body=3, crack=5), loop=True)
master(f9, -9.0, 'f9-roar', loop=True)
f9l = rd('f9-liftoff'); env = envelope(f9l)[:, None]
master(fade(ff(f9l + 0.5 * rms(f9l[int(SR * 8):int(SR * 13)]) * tile(crack, len(f9l)) * env ** 1.3, eq(body=3, crack=5)), 0.01, 3), -9.6, 'f9-liftoff')

# ---------- Falcon Heavy (27 Merlins): pad-mic crackle + Merlin body + rumble ----------
fh = unit(fhr) + 0.95 * f9body + 0.4 * rum_u + 0.35 * swap(np.roll(crack, int(SR * 6.2), 0))
master(ff(fh, eq(body=4, crack=2), loop=True), -8.7, 'fh-roar', loop=True)
fhl = rd('fh-liftoff'); env = envelope(fhl, 0.4)[:, None]
fl = unit(fhl) + (0.95 * tile(f9body, len(fhl)) + 0.4 * tile(rum_u, len(fhl))) * env
master(fade(ff(fl, eq(body=4, crack=2)), 0.01, 4), -9.4, 'fh-liftoff')

# ---------- Saturn V (SLS pad mic profile) + shared rumble ----------
master(ff(unit(svr) + 0.3 * np.roll(cl3, int(SR * 3.3), 0), eq(body=4, crack=5, sub=1), loop=True), -8.8, 'saturn-roar', loop=True)
svs = svl[max(0, on - int(SR * 0.5)):]; env = envelope(svs)[:, None]
master(fade(ff(unit(svs) + 0.3 * tile(cl3, len(svs)) * env ** 1.3, eq(body=4, crack=5, sub=1)), 0.005, 5), -9.4, 'saturn-liftoff')
master(ff(rum, 'equalizer=f=90:t=q:w=1:g=3,equalizer=f=180:t=q:w=1:g=3,highpass=f=28:p=2', loop=True), -10.5, 'rumble', loop=True)

# ---------- one-shots ----------
master(ff(rd('sonic-boom'), eq(body=3, crack=3)), -9.5, 'sonic-boom')
master(ff(rd('explosion'), eq(body=3, crack=3)), -9.5, 'explosion')
master(ff(rd('stage-sep'), eq(body=3, crack=3)), -10.5, 'stage-sep')
master(ff(rd('touchdown'), eq(body=3, crack=2)), -10.5, 'touchdown')
master(ff(rd('chute'), eq(body=2, crack=4)), -11.5, 'chute')
master(ff(rd('splash'), eq(body=3, crack=2)), -11.5, 'splash')
master(ff(rd('rcs-puff'), eq(body=0, crack=2)), -13, 'rcs-puff')
print('built')
