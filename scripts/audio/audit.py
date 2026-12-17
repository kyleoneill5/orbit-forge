import subprocess,json,glob,os,re,numpy as np
O='/workspace/orbit-forge-fix/shell/src-main/public/audio'
print('%-20s %5s %2s %4s %6s %7s %5s %12s %6s %6s %6s %s'%('file','sr','ch','kbps','dur','peakdB','clip','LUFS/TP','80-250','2-8k','air','seam'))
for f in sorted(glob.glob(O+'/*.mp3')):
    p=json.loads(subprocess.run(['ffprobe','-v','error','-show_entries','stream=sample_rate,channels,bit_rate:format=duration','-of','json',f],capture_output=True,text=True).stdout)
    s=p['streams'][0]; dur=float(p['format']['duration'])
    x=np.frombuffer(subprocess.run(['ffmpeg','-v','error','-i',f,'-f','f32le','-ac','2','-'],capture_output=True).stdout,np.float32).reshape(-1,2)
    pk=20*np.log10(np.abs(x).max()); clip=int((np.abs(x)>=0.999).sum())
    e=subprocess.run(['ffmpeg','-hide_banner','-i',f,'-af','ebur128=peak=true','-f','null','-'],capture_output=True,text=True).stderr
    I=re.findall(r'I:\s+(-?[\d.]+) LUFS',e)[-1]; TP=re.findall(r'Peak:\s+(-?[\d.]+) dBFS',e)[-1]; I=I+'/'+TP
    m=x.mean(1); S=np.abs(np.fft.rfft(m))**2; fr=np.fft.rfftfreq(len(m),1/int(s['sample_rate'])); tot=S.sum()
    b=lambda a,c: 10*np.log10(S[(fr>=a)&(fr<c)].sum()/tot+1e-20)
    seam=''
    if 'roar' in f or 'rumble' in f:
        nz=np.where(np.abs(x).max(1)>1e-3)[0]; x=x[nz[0]:nz[-1]+1]  # same trim as src/audio.js (drops MP3 encoder padding)
        n=int(0.05*int(s['sample_rate'])); ra=np.sqrt((x[-n:]**2).mean()); rb=np.sqrt((x[:n]**2).mean())
        jump=np.abs(x[0]-x[-1]).max(); typ=np.abs(np.diff(x,axis=0)).mean(0).max()*4
        seam='rmsΔ %.2f dB, jump %.4f (typ step %.4f)'%(20*np.log10(rb/ra),jump,typ)
    print('%-20s %5s %2d %4d %6.2f %7.2f %5d %12s %6.1f %6.1f %6.1f %s'%(os.path.basename(f),s['sample_rate'],s['channels'],int(s['bit_rate'])//1000,dur,pk,clip,I,b(80,250),b(2000,8000),b(12000,18000),seam))
