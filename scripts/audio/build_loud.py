"""ORBIT FORGE HD audio master (PR #19): loud, phone-friendly, true-peak safe, seamless loops.
Run from the folder holding the raw sources (see public/audio/CREDITS.md)."""
import subprocess, numpy as np, re, wave
SR = 48000
O = '/workspace/orbit-forge-fix/shell/src-main/public/audio'
HP = 'highpass=f=28'
P2 = 'pan=stereo|c0=c1|c1=c1'

def load(f, ss, t, pan=None, af=''):
    flt = [x for x in (pan, af) if x]
    a = ['ffmpeg', '-v', 'error', '-ss', str(ss), '-t', str(t), '-i', f] + (['-af', ','.join(flt)] if flt else []) + ['-ac', '2', '-ar', str(SR), '-f', 'f32le', '-']
    return np.frombuffer(subprocess.run(a, capture_output=True).stdout, np.float32).reshape(-1, 2).copy()

def widen(x, ms=11):
    m = x.mean(1); d = int(SR * ms / 1000); y = np.zeros_like(x); dl = np.concatenate([np.zeros(d), m[:-d]])
    y[:, 0] = m + 0.18 * dl; y[:, 1] = m - 0.18 * dl; return y

def loop(x, xf=1.5):
    n = int(SR * xf); body = x[:-n].copy(); tail = x[-n:]; t = np.linspace(0, np.pi / 2, n)[:, None]
    body[:n] = body[:n] * np.sin(t) + tail * np.cos(t); return body

def env(x, a=0.01, r=None):
    n = len(x); e = np.ones(n); na = int(SR * a); e[:na] = np.linspace(0, 1, na)
    if r: nr = int(SR * r); e[-nr:] = np.linspace(1, 0, nr) ** 2
    return x * e[:, None]

def shaped(x, a, d):
    t = np.arange(len(x)) / SR; e = np.minimum(1, t / a) * np.exp(-np.maximum(0, t - a) / d); return x * e[:, None]

def wr(path, y):
    w = wave.open(path, 'w'); w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
    w.writeframes((np.clip(y, -1, 1) * 32767).astype(np.int16).tobytes()); w.close()

def rd(path):
    return np.frombuffer(subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-f', 'f32le', '-ac', '2', '-ar', str(SR), '-'], capture_output=True).stdout, np.float32).reshape(-1, 2).copy()

def lufs(path):
    e = subprocess.run(['ffmpeg', '-hide_banner', '-i', path, '-af', 'ebur128', '-f', 'null', '-'], capture_output=True, text=True).stderr
    return float(re.findall(r'I:\s+(-?[\d.]+) LUFS', e)[-1])

# Phone-speaker EQ: chest/body 80-250 Hz and 2-8 kHz crackle up, sub below 30 Hz off.
EQ = 'highpass=f=32:p=2,equalizer=f=140:t=o:w=1.3:g=4.5,equalizer=f=4200:t=o:w=1.6:g=3.5,equalizer=f=60:t=o:w=1:g=-1.5'

def process(x, gain_db, lim=0.89):
    wr('/tmp/m_in.wav', x)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', '/tmp/m_in.wav', '-af',
                    EQ + f',volume={gain_db}dB,alimiter=limit={lim}:attack=2:release=60:level=false:latency=1',
                    '-c:a', 'pcm_f32le', '/tmp/m_out.wav'], check=True)
    return rd('/tmp/m_out.wav')

BRIGHT = {'fh-roar': 0.78, 'fh-liftoff': 0.78, 'rcs-puff': 0.8, 'splash': 0.82, 'starship-liftoff': 0.84, 'starship-roar': 0.86, 'chute': 0.86}

def master(x, name, target, is_loop=False):
    n = len(x)
    src = np.concatenate([x, x, x]) if is_loop else x   # limiter in steady state; keep the middle copy
    g = 0.0
    for _ in range(3):
        y = process(src, g, BRIGHT.get(name, 0.89))
        mid = y[n:2 * n] if is_loop else y
        wr('/tmp/m_chk.wav', mid); I = lufs('/tmp/m_chk.wav')
        if abs(I - target) < 0.4: break
        g += target - I
    wr('/tmp/m_chk.wav', mid)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', '/tmp/m_chk.wav', '-ar', str(SR), '-ac', '2', '-c:a', 'libmp3lame', '-b:a', '256k', f'{O}/{name}.mp3'], check=True)

L = 15.5
# Falcon 9: USSF MDA CHORUS launch audio
master(loop(load('src7.webm', 12, L, af=HP)), 'f9-roar', -9, True)
master(env(load('src7.webm', 9.5, 15, af=HP), 0.02, 3), 'f9-liftoff', -9.5)
# Falcon Heavy: NASA KSC pad mic 2 (Roman)
fh = widen(load('src1.mp3', 2994, L, P2, HP + ',dynaudnorm=f=500:g=31:m=8'), 9)
master(loop(fh), 'fh-roar', -9, True)
master(env(widen(load('src1.mp3', 2991, 18, P2, HP), 9), 0.02, 4), 'fh-liftoff', -9.5)
# Saturn V profile + shared rumble: NASA Artemis II SLS pad camera mic CS6 (192 kHz WAV)
master(loop(widen(load('sls_cs6.wav', 461, L, af=HP))), 'saturn-roar', -9, True)
master(env(widen(load('sls_cs6.wav', 455.5, 30, af=HP)), 0.01, 6), 'saturn-liftoff', -9.5)
master(loop(widen(load('sls_cs6.wav', 461, L, af=HP + ',lowpass=f=260,lowpass=f=260'), 17)), 'rumble', -11, True)
# Starship / Super Heavy (33 Raptors): built from clean pad mics only, no commentary/crowd.
# Body: two offset SLS pad-mic takes, one lowered 4 % (bigger, denser engine cluster); crackle: Falcon Heavy pad mic 2.
def ship(ss_a, ss_b, ss_c, t):
    a = widen(load('sls_cs6.wav', ss_a, t, af=HP), 11)
    b = widen(load('sls_cs6.wav', ss_b, t * 1.04 + 0.1, af=HP + ',asetrate=46080,aresample=48000'), 17)[:len(a)]
    c = widen(load('src1.mp3', ss_c, t, P2, HP + ',highpass=f=650,dynaudnorm=f=400:g=21:m=6'), 7)[:len(a)]
    n = min(len(a), len(b), len(c))
    return a[:n] + 0.8 * b[:n] + 0.55 * c[:n]
master(loop(ship(461, 466, 2994, L)), 'starship-roar', -8.5, True)
lo = ship(455.5, 456.5, 2991, 22)
master(env(lo, 0.01, 5), 'starship-liftoff', -9)
# Boom / explosion
boom = load('boom.ogg', 0, 7.3, af=HP); b2 = np.zeros((len(boom) + int(SR * 0.42), 2)); b2[:len(boom)] += boom; b2[int(SR * 0.42):] += 0.8 * boom
master(env(widen(b2[:int(SR * 5)], 7), 0.002, 1.5), 'sonic-boom', -9.5)
master(env(widen(load('expl.mp3', 0, 4.4, af=HP), 6), 0.002, 1.2), 'explosion', -9.5)
# Mechanical one-shots shaped from the real recordings
crack = load('src1.mp3', 2996, 1.0, P2, 'highpass=f=1200,lowpass=f=9000')
master(widen(shaped(crack[:int(SR * 0.35)], 0.006, 0.06), 5), 'rcs-puff', -16)
low = load('boom.ogg', 0, 1.2, af='lowpass=f=900')
sep = np.zeros((int(SR * 1.4), 2)); sep[:len(low)] += shaped(low, 0.002, 0.18); sep[int(SR * 0.03):int(SR * 0.53)] += 0.5 * shaped(crack[:int(SR * 0.5)], 0.003, 0.05)
master(widen(sep, 4), 'stage-sep', -11)
chute = np.zeros((int(SR * 1.6), 2)); chute[:len(low)] += 0.8 * shaped(load('boom.ogg', 0, 1.2, af='bandpass=f=400:w=600'), 0.01, 0.12)
hiss = load('src1.mp3', 2997, 1.6, P2, 'bandpass=f=1500:w=2500'); chute[:len(hiss)] += 0.6 * shaped(hiss, 0.05, 0.4)
master(widen(chute, 6), 'chute', -12)
master(widen(shaped(load('boom.ogg', 0, 1.0, af='lowpass=f=260'), 0.003, 0.15), 8), 'touchdown', -11)
master(widen(shaped(load('src1.mp3', 2995, 2.5, P2, 'lowpass=f=5000,highpass=f=120'), 0.02, 0.55), 10), 'splash', -12)
print('built')
