import subprocess, numpy as np, os, json
SR=48000; O='/workspace/orbit-forge-fix/shell/src-main/public/audio'
def load(f, ss, t, pan=None, af=''):
    flt=[]
    if pan: flt.append(pan)
    if af: flt.append(af)
    a=['ffmpeg','-v','error','-ss',str(ss),'-t',str(t),'-i',f]+(['-af',','.join(flt)] if flt else [])+['-ac','2','-ar',str(SR),'-f','f32le','-']
    return np.frombuffer(subprocess.run(a,capture_output=True).stdout,np.float32).reshape(-1,2).copy()
def widen(x, ms=11):  # mono -> stereo decorrelation (Haas + complementary comb), keeps mono-compatibility
    m=x.mean(1); d=int(SR*ms/1000); y=np.zeros_like(x); dl=np.concatenate([np.zeros(d),m[:-d]])
    y[:,0]=m+0.18*dl; y[:,1]=m-0.18*dl; return y
def loop(x, xf=1.5):
    n=int(SR*xf); body=x[:-n].copy(); tail=x[-n:]; t=np.linspace(0,np.pi/2,n)[:,None]
    body[:n]=body[:n]*np.sin(t)+tail*np.cos(t); return body
def env(x, a=0.01, r=None):
    n=len(x); e=np.ones(n); na=int(SR*a); e[:na]=np.linspace(0,1,na)
    if r: nr=int(SR*r); e[-nr:]=np.linspace(1,0,nr)**2
    return x*e[:,None]
def save(x, name, lufs):
    import wave, re
    tmp='/tmp/hd_'+name+'.wav'
    def wr(y):
        w=wave.open(tmp,'w'); w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((np.clip(y,-1,1)*32767).astype(np.int16).tobytes()); w.close()
    wr(x)
    e=subprocess.run(['ffmpeg','-hide_banner','-i',tmp,'-af','ebur128','-f','null','-'],capture_output=True,text=True).stderr
    I=float(re.findall(r'I:\s+(-?[\d.]+) LUFS',e)[-1])
    g=10**((lufs-I)/20); pk=np.abs(x).max()*g; lim=10**(-3.2/20)
    if pk>lim: g*=lim/pk          # static gain only: no limiter state, so loop ends stay continuous
    wr(x*g)
    subprocess.run(['ffmpeg','-v','error','-y','-i',tmp,'-ar',str(SR),'-ac','2','-c:a','libmp3lame','-b:a','224k',f'{O}/{name}.mp3'],check=True)
HP='highpass=f=28'
# Falcon 9 (USSF MDA CHORUS launch video, 48 kHz stereo Opus)
f9=load('src7.webm',12,15.5,af=HP); save(loop(f9),'f9-roar',-18)
save(env(load('src7.webm',9.5,15,af=HP),0.02,3),'f9-liftoff',-16)
# Falcon Heavy (NASA KSC pad mic 2, Roman launch, 48 kHz stereo file, CH2 = Pad 2, unclipped)
P2='pan=stereo|c0=c1|c1=c1'
fh=widen(load('src1.mp3',2994,15.5,P2,HP+',dynaudnorm=f=500:g=31:m=8'),9); save(loop(fh),'fh-roar',-18)
save(env(widen(load('src1.mp3',2991,18,P2,HP),9),0.02,4),'fh-liftoff',-16)
# Starship (Flight 13 CC0 recording, 44.1k AAC stereo)
ss=load('ship13.mp4',26,15.5,af=HP); save(loop(ss),'starship-roar',-18)
save(env(load('ship13.mp4',8,18,af=HP),0.02,4),'starship-liftoff',-16)
# Heavy-lift (Saturn V profile + shared deep rumble layer): NASA Artemis II SLS pad camera mic CS6, 192 kHz / 32-bit WAV
sv=widen(load('sls_cs6.wav',461,15.5,af=HP)); save(loop(sv),'saturn-roar',-18)
save(env(widen(load('sls_cs6.wav',455.5,30,af=HP)),0.01,6),'saturn-liftoff',-16)
rum=widen(load('sls_cs6.wav',461,15.5,af=HP+',lowpass=f=180,lowpass=f=180'),17); save(loop(rum),'rumble',-20)
# Boom / explosion
boom=load('boom.ogg',0,7.3,af=HP); b2=np.zeros((len(boom)+int(SR*0.42),2)); b2[:len(boom)]+=boom; b2[int(SR*0.42):]+=0.8*boom
save(env(widen(b2[:int(SR*5)],7),0.002,1.5),'sonic-boom',-14)
save(env(widen(load('expl.mp3',0,4.4,af=HP),6),0.002,1.2),'explosion',-14)
# Mechanical one-shots shaped from the real recordings above (no synthesized noise)
def shaped(x, a, d):
    n=len(x); t=np.arange(n)/SR; e=np.minimum(1,t/a)*np.exp(-np.maximum(0,t-a)/d); return x*e[:,None]
crack=load('src1.mp3',2996,1.0,P2,'highpass=f=1200,lowpass=f=9000')     # pad-mic crackle (gas-jet hiss)
save(widen(shaped(crack[:int(SR*0.35)],0.006,0.06),5),'rcs-puff',-20)
low=load('boom.ogg',0,1.2,af='lowpass=f=900')
sep=np.zeros((int(SR*1.4),2)); sep[:len(low)]+=shaped(low,0.002,0.18); sep[int(SR*0.03):int(SR*0.03)+int(SR*0.5)]+=0.5*shaped(crack[:int(SR*0.5)],0.003,0.05)
save(widen(sep,4),'stage-sep',-16)
chute=np.zeros((int(SR*1.6),2)); chute[:len(low)]+=0.8*shaped(load('boom.ogg',0,1.2,af='bandpass=f=400:w=600'),0.01,0.12)
hiss=load('src1.mp3',2997,1.6,P2,'bandpass=f=1500:w=2500'); chute[:len(hiss)]+=0.6*shaped(hiss,0.05,0.4)
save(widen(chute,6),'chute',-18)
td=shaped(load('boom.ogg',0,1.0,af='lowpass=f=260'),0.003,0.15); save(widen(td,8),'touchdown',-16)
sp=load('src1.mp3',2995,2.5,P2,'lowpass=f=5000,highpass=f=120'); sp=shaped(sp,0.02,0.55); save(widen(sp,10),'splash',-18)
print('built')
