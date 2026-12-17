# ORBIT FORGE audio sources (HD)

All files (v20 loud HD remaster, built by scripts/audio/build_loud.py): 48 kHz stereo, 320 kbps CBR MP3,
EQ'd to translate on phone speakers and desktop (80-250 Hz body, 2-8 kHz crackle), mastered through a
4x-oversampled true-peak limiter: engine loops -8.6 to -9.1 LUFS, liftoffs/booms/explosion -9.4 to -9.9 LUFS,
small one-shots -10.7 to -13.2 LUFS, true peak <= -0.6 dBTP after MP3 decode, zero clipped samples.
Engine loops are 14 s, level-flattened circularly so the seam stays seamless; the game also trims decoder
padding and blends a 40 ms seam on load.

| File | Real source | License |
|---|---|---|
| f9-roar.mp3, f9-liftoff.mp3 | US Space Force / SLD 45 video "Falcon 9 MDA CHORUS Launches from Cape Canaveral SFS" (DVIDS 1031829), Wikimedia Commons, 48 kHz stereo Opus track | Public domain (US Gov) |
| fh-roar.mp3, fh-liftoff.mp3 | NASA KSC "Nancy Grace Roman Space Telescope Launch - Pad 1 (CH1), Pad 2 (CH2)" (KSC-20260830-AU-RTD01-0001), Falcon Heavy, Pad 2 channel (Pad 1 clipped and was rejected), 48 kHz | Public domain (NASA) |
| starship-roar.mp3, starship-liftoff.mp3 | Built from scratch for Super Heavy's 33 Raptors from the public-domain NASA recordings in this table: SLS pad-mic body (Artemis II CS6, 192 kHz) + Falcon Heavy pad-mic 2 supersonic crackle stacked three times (offset, stereo-swapped) like an engine cluster + Falcon 9 low-mid growl + deep pad rumble. No commentary or crowd (the earlier Flight 13 recording is no longer used). | Public domain (NASA / USSF) |
| saturn-roar.mp3, saturn-liftoff.mp3, rumble.mp3 | NASA KSC "Artemis II Live Launch Coverage - Pad CS6" (KSC-20260401-AU-LMM01-0001), SLS pad camera mic, 192 kHz / 32-bit WAV (mono, widened to stereo). Used for the Saturn V profile and the shared deep rumble layer: no clean HD Saturn V recording exists (Apollo-era audio is mono film/tape). | Public domain (NASA) |
| sonic-boom.mp3 | "Sonic-boom-massive-sound.ogg" by AirMan, Wikimedia Commons (F/A-18 overhead), doubled 420 ms apart | CC BY 3.0 |
| explosion.mp3 | "Explosion Sound Effect" by Davemadson, Internet Archive | CC0 1.0 |
| rcs-puff, stage-sep, chute, touchdown, splash | Shaped offline from the recordings above (Falcon Heavy pad-mic crackle, sonic-boom low end) with smooth attack/decay envelopes | as above |
