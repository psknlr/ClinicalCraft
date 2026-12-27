# film-finish.py raw.mp4 out.mp4 [crf]: captions (ASS), sound (the page's own cues, synthesised by the recipes of
# laparoscopy/sound.ts) and the final file, from $OUT/film.json. Needs numpy, ffmpeg with libass, the Inter and
# WenQuanYi Zen Hei fonts.
import json,os,subprocess,numpy as np,sys
O=os.environ.get('OUT','.')
raw,out=sys.argv[1:3]; d=json.load(open(f'{O}/film.json')); L=d['log']; FPS=d['fps']
T={}
for e in L: T.setdefault(e['k'],e['t'])
K=1920/d.get('width',1920); END=T['review']; CARD=8.0; TOTAL=END+CARD
def tc(t): t=max(0,t); return f"{int(t//3600)}:{int(t%3600//60):02d}:{t%60:05.2f}"
ev=[]
def line(a,b,text,style='Body',layer=2): ev.append(f"Dialogue: {layer},{tc(a)},{tc(b)},{style},,0,0,0,,{text}")
def panel(a,b,x,y,w,h):
    r=14; p=f"m {r} 0 l {w-r} 0 b {w} 0 {w} 0 {w} {r} l {w} {h-r} b {w} {h} {w} {h} {w-r} {h} l {r} {h} b 0 {h} 0 {h} 0 {h-r} l 0 {r} b 0 0 0 0 {r} 0"
    line(a,b,f"{{\\pos({x},{y})\\an7\\fad(250,250)\\1c&H1C1206&\\1a&H38&\\bord0\\shad0\\p1}}{p}",'Body',1)
X,Y=84,0
def caption(a,b,n,title,lines):
    h=112+44*len(lines); y=1080-60-h; w=max(560,int(max([len(title)*28]+[len(s)*17.2 for s in lines]))+72)
    panel(a,b,X,y,w,h); f="\\fad(250,250)"
    line(a,b,f"{{\\pos({X+34},{y+40})\\an4{f}}}{n} of 11",'Num'); line(a,b,f"{{\\pos({X+34},{y+78})\\an4{f}}}{title}",'Title')
    for i,s in enumerate(lines): line(a,b,f"{{\\pos({X+34},{y+124+44*i})\\an4{f}}}{s}")
    return y
# opening
line(.4,3.9,"{\\pos(84,850)\\an1\\fad(400,300)}Gallbladder surgery in a mirror-image patient",'Big'); panel(.3,3.95,48,752,1180,268)
line(.4,3.9,"{\\pos(84,908)\\an1\\fad(400,300)}ClinicalCraft, Case 126: laparoscopic cholecystectomy, situs inversus totalis")
line(.4,3.9,"{\\pos(84,960)\\an1\\fad(400,300)}A simulation, not footage of a patient. Not reviewed by clinicians.",'Small')
seq=[('expose','triangle',"Open the triangle",["The grasper draws the neck of the gallbladder to the patient's left.","The organs lie the other way round in this patient."]),
('triangle','plate',"Clear the triangle",["The dissector strokes the fat away.","Ducts and vessels appear as it goes."]),
('plate','free',"Lift the neck off the liver",["The lower third of the gallbladder comes off its bed."]),
('free','name',"Free what enters the gallbladder",["Each one is freed all round before anything is cut."]),
('name','pause',"Name them",["The operator says what each one is."]),
('pause','clip',"Stop and look",None),
('clip','divide',"Clip",["Three clips on the duct, two on the artery."]),
('divide','bed',"Divide between the clips",["The scissors cut each one between its clips."]),
('bed','bag',"Take it off the liver",["The hook frees the gallbladder from its bed."]),
('bag','inspect',"Bag it and bring it out",["The gallbladder leaves in a retrieval bag."])]
for n,(a,b,title,lines) in enumerate(seq,1):
    t0,t1=T[a]+.15,T[b]-.05
    if lines: caption(t0,t1,n,title,lines)
    else:
        items=["Triangle cleared of fat and fibrous tissue","Lower third of the gallbladder off the liver","Two structures enter, each free all round"]
        y=caption(t0,t1,n,title,["Critical view of safety, before anything is clipped:"]+[""]*3); 
        for i,s in enumerate(items):
            c=[e['t'] for e in L if e['k']=='check'][i]; yy=y+124+44*(i+1)
            line(t0,t1,f"{{\\pos({X+84},{yy})\\an4\\fad(250,250)}}{s}"); line(c,t1,f"{{\\pos({X+34},{yy})\\an4\\fad(120,250)\\fscx100}}✓",'Tick')
caption(T["inspect"]+.1,END-.4,11,"Look once more",["The bed and both stumps are checked before finishing."]) 
line(4.1,END-.4,"{\\pos(1890,1054)\\an3\\fad(300,300)}ClinicalCraft simulation",'Tag')
# names beside the duct and the artery
tr=d['track']; nm={'T2':T['named T2'],'T3':T['named T3']}
for f,p2,p3 in tr:
    t=f/FPS
    for h,p,name,dx,dy in (('T2',p2,'cystic duct',150,96),('T3',p3,'cystic artery',-120,-150)):
        if not p: continue
        x,y=p; x=x*K-(46 if h=='T3' else 0); y*=K; lx,ly=x+dx,y+dy; txt=f"{h}  {name}" if t>=nm[h] else h
        line(t,t+1/FPS,f"{{\\pos(0,0)\\an7\\1c&HF5F9EE&\\bord0\\shad0\\p1}}m {x-1.5:.0f} {y:.0f} l {x+1.5:.0f} {y:.0f} l {lx+1.5:.0f} {ly:.0f} l {lx-1.5:.0f} {ly:.0f}",'Body',2)
        line(t,t+1/FPS,f"{{\\pos({lx:.1f},{ly+(8 if dy>0 else -8):.1f})\\an{8 if dy>0 else 2}}}{txt}",'Label',3)
# closing card
C=END+.3
def end(y,s,st,dt=0): line(C+dt,TOTAL-.3,f"{{\\pos(960,{y})\\an5\\fad(400,400)}}{s}",st)
end(250,"What the simulation recorded",'Big'); end(360,"The safety view was truly there.",'Good',.4); end(420,"No injury and no unsafe step.",'Good',.7)
import re
r=[e for e in L if e['k']=='review'][0]; m=re.search(r'(\d+) steps, (\d+) instrument changes, \d+ clashes, (\d+) simulated minutes',d['review'])
end(480,f"{m[1]} steps, {m[3]} simulated minutes",'Body',1.0)
for y,s,f in [(680,"Teaching case adapted from a published report. Not medical advice. Not reviewed by clinicians.",''),(720,"The picture was drawn frame by frame, so it does not show live speed.",''),(780,"张少博, 余仁斌. 内脏完全反位腹腔镜胆囊切除术一例. 肝胆胰外科杂志. 2024;36(3):180-181.",'\\fnWenQuanYi Zen Hei'),(820,"Organ surfaces: BodyParts3D, © The Database Center for Life Science, CC BY 4.0, mirrored and remeshed.",''),(860,"Ducts and vessels after Layered Human (MIT).",'')]:
    end(y,(f"{{{f}}}" if f else '')+s,'Small',1.2)
S=lambda n,font,size,col,bold=0,out=0:f"Style: {n},{font},{size},{col},&H00FFFFFF,&H00100A04,&H80000000,{bold},0,0,0,100,100,0,0,1,{out},0,7,0,0,0,1"
head="[Script Info]\nScriptType: v4.00+\nPlayResX: 1920\nPlayResY: 1080\nWrapStyle: 2\nScaledBorderAndShadow: yes\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n"
W="&H00F5F9EE"; G="&H00D4E4A9"
head+="\n".join([S('Body','Inter',34,W),S('Small','Inter',27,"&H00D6DCC4"),S('Tag','Inter',22,"&H60D6DCC4"),S('Num','Inter',26,G),S('Title','Inter Display SemiBold',50,W),S('Big','Inter Display SemiBold',60,W),S('Good','Inter Display SemiBold',42,G),S('Tick','DejaVu Sans',36,G,1),S('Label','Inter Display SemiBold',34,W,0,3)])
open(f'{O}/film.ass','w').write(head+"\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n"+"\n".join(ev)+"\n")
# sound
SR=48000; N=int(TOTAL*SR)+SR; a=np.zeros(N); rng=np.random.default_rng(3)
def band(x,f,q):
    w=2*np.pi*f/SR; al=np.sin(w)/(2*q); b0=al; a0=1+al; a1=-2*np.cos(w); a2=1-al; y=np.zeros_like(x); x1=x2=y1=y2=0.
    for i,v in enumerate(x):
        o=(b0*v-b0*x2-a1*y1-a2*y2)/a0; x2,x1=x1,v; y2,y1=y1,o; y[i]=o
    return y
def burst(t,n,f,peak,q):
    k=int(n*SR); e=peak*np.exp(np.log(.0008/peak)*np.arange(k)/k); i=int(t*SR); a[i:i+k]+=band(rng.uniform(-1,1,k),f,q)*e
for e in L:
    if e['k']=='cue':
        t=e['at']
        if e['s']=='clip': burst(t,.03,3200,.22,6); burst(t+.09,.05,1900,.28,8)
        if e['s']=='cut': burst(t,.07,5200,.12,3); burst(t+.06,.03,2600,.2,8)
        if e['s']=='grasp': [burst(t+i*.035,.018,2400+i*200,.09,9) for i in range(3)]
on=[e['t'] for e in L if e['k']=='cautery-on']; off=[e['t'] for e in L if e['k']=='cautery-off']
for s,x in zip(on,off):
    k=int((x-s+.25)*SR); t=np.arange(k)/SR; env=np.minimum(1,t/.06)*np.minimum(1,np.maximum(0,(x-s+.2-t)/.2)); i=int(s*SR)
    a[i:i+k]+=.06*env*(.4*np.sin(2*np.pi*480*t)+band(rng.uniform(-1,1,k),4200,.8))
a=np.clip(a*6.5,-.9,.9); import wave
w=wave.open(f'{O}/film.wav','wb'); w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes((a[:int(TOTAL*SR)]*32767).astype('<i2').tobytes()); w.close()
size=subprocess.run(['ffprobe','-v','error','-show_entries','stream=width,height','-of','csv=p=0',raw],capture_output=True,text=True).stdout.strip().split(',')
vf=f"trim=duration={END},setpts=PTS-STARTPTS,fade=t=in:d=0.6,fade=t=out:st={END-.45}:d=0.45,tpad=stop_mode=add:stop_duration={CARD}:color=black,scale=1920:1080:flags=lanczos,ass={O}/film.ass,format=yuv420p"
subprocess.run(['ffmpeg','-loglevel','error','-y','-i',raw,'-i',f'{O}/film.wav','-vf',vf,'-r',str(FPS),'-c:v','libx264','-preset','slow','-crf',sys.argv[3] if len(sys.argv)>3 else '20','-profile:v','high','-level','4.1','-maxrate','4M','-bufsize','8M','-c:a','aac','-b:a','128k','-ac','2','-movflags','+faststart','-shortest',out],check=True)
print(TOTAL,subprocess.run(['ls','-la',out],capture_output=True,text=True).stdout)
