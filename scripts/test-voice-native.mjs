import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
const root = path.resolve(import.meta.dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nvu-voice-jvm-'));
// Controlled Android/Capacitor ports. The actual production playback classes
// below are compiled and executed; this is not an Android/device validation.
const files = {
 'android/os/SystemClock.java': `package android.os; public class SystemClock { public static long now=100000; public static long elapsedRealtime(){return now;} }`,
 'android/os/Looper.java': `package android.os; public class Looper { public static Looper getMainLooper(){return new Looper();} }`,
 'android/os/Handler.java': `package android.os; import java.util.*; public class Handler {
 record T(long at,Runnable fn){} static ArrayList<T> q=new ArrayList<>(); public Handler(Looper l){} public boolean post(Runnable r){q.add(new T(SystemClock.now,r));return true;}
 public boolean postDelayed(Runnable r,long ms){q.add(new T(SystemClock.now+ms,r));return true;} public void removeCallbacks(Runnable r){q.removeIf(t->t.fn==r);}
 public static void flush(){advance(0);} public static void advance(long ms){long end=SystemClock.now+ms;int n=0;while(true){T t=q.stream().filter(x->x.at<=end).min(Comparator.comparingLong(T::at)).orElse(null);if(t==null)break;if(++n>10000)throw new AssertionError("timer loop");q.remove(t);SystemClock.now=t.at;t.fn.run();}SystemClock.now=end;} }`,
 'android/content/SharedPreferences.java': `package android.content; import java.util.*; public class SharedPreferences { private final Map<String,Object> v=new HashMap<>();
 public boolean getBoolean(String k,boolean d){return v.get(k) instanceof Boolean b?b:d;} public String getString(String k,String d){return v.get(k) instanceof String s?s:d;}
 public long getLong(String k,long d){return v.get(k) instanceof Number n?n.longValue():d;} public float getFloat(String k,float d){return v.get(k) instanceof Number n?n.floatValue():d;}
 public Editor edit(){return new Editor();} public class Editor { public Editor putBoolean(String k,boolean x){v.put(k,x);return this;} public Editor putString(String k,String x){v.put(k,x);return this;}
 public Editor putLong(String k,long x){v.put(k,x);return this;} public Editor putFloat(String k,float x){v.put(k,x);return this;} public Editor remove(String k){v.remove(k);return this;} public void apply(){} } }`,
 'android/content/Context.java': `package android.content; import java.util.*; import android.content.res.AssetManager; public class Context { public static final int MODE_PRIVATE=0;
 public static final String AUDIO_SERVICE="audio",NOTIFICATION_SERVICE="notification"; public final android.media.AudioManager audio=new android.media.AudioManager(); public final android.app.NotificationManager notifications=new android.app.NotificationManager(); public Object getSystemService(String n){return "audio".equals(n)?audio:"notification".equals(n)?notifications:null;}
 private final Map<String,SharedPreferences> p=new HashMap<>(); public Context getApplicationContext(){return this;} public SharedPreferences getSharedPreferences(String k,int mode){return p.computeIfAbsent(k,x->new SharedPreferences());} public AssetManager getAssets(){return new AssetManager();} }`,
 'android/content/res/AssetFileDescriptor.java': `package android.content.res; import java.io.*; public class AssetFileDescriptor implements AutoCloseable { public static String last; public AssetFileDescriptor(String p){last=p;} public FileDescriptor getFileDescriptor(){return new FileDescriptor();}public long getStartOffset(){return 0;} public long getLength(){return 1;} public void close(){} }`,
 'android/content/res/AssetManager.java': `package android.content.res; import java.io.*; public class AssetManager { public AssetFileDescriptor openFd(String p)throws IOException{if(!new File(System.getProperty("nvu.root"),p).isFile())throw new FileNotFoundException(p);return new AssetFileDescriptor(p);} }`,
 'android/media/AudioManager.java': `package android.media; public class AudioManager {
 public static final int MODE_NORMAL=0,MODE_RINGTONE=1,MODE_IN_CALL=2,MODE_IN_COMMUNICATION=3,RINGER_MODE_SILENT=0,RINGER_MODE_VIBRATE=1,RINGER_MODE_NORMAL=2,AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK=3,AUDIOFOCUS_REQUEST_FAILED=0,AUDIOFOCUS_REQUEST_GRANTED=1,AUDIOFOCUS_LOSS=-1,AUDIOFOCUS_LOSS_TRANSIENT=-2,STREAM_MUSIC=3;
 public interface OnAudioFocusChangeListener { void onAudioFocusChange(int change); }
 public int mode=MODE_NORMAL,ringer=RINGER_MODE_NORMAL,focusResult=AUDIOFOCUS_REQUEST_GRANTED,requests=0,abandons=0; public OnAudioFocusChangeListener listener;
 public int getMode(){return mode;} public int getRingerMode(){return ringer;}
 public int requestAudioFocus(AudioFocusRequest r){requests++;listener=r.listener;return focusResult;} public int requestAudioFocus(OnAudioFocusChangeListener l,int s,int g){requests++;listener=l;return focusResult;}
 public int abandonAudioFocusRequest(AudioFocusRequest r){abandons++;return 1;} public int abandonAudioFocus(OnAudioFocusChangeListener l){abandons++;return 1;} }`,
 'android/media/AudioFocusRequest.java': `package android.media; public class AudioFocusRequest { public AudioManager.OnAudioFocusChangeListener listener; public static class Builder { AudioManager.OnAudioFocusChangeListener l; public Builder(int gain){} public Builder setAudioAttributes(AudioAttributes a){return this;}
 public Builder setOnAudioFocusChangeListener(AudioManager.OnAudioFocusChangeListener l,android.os.Handler h){this.l=l;return this;} public AudioFocusRequest build(){AudioFocusRequest r=new AudioFocusRequest();r.listener=l;return r;} } }`,
 'android/app/NotificationManager.java': `package android.app; public class NotificationManager { public static final int INTERRUPTION_FILTER_ALL=1; public int filter=1; public int getCurrentInterruptionFilter(){return filter;} }`,
 'android/os/Build.java': `package android.os; public class Build { public static class VERSION { public static int SDK_INT=34; } }`,
 'android/media/AudioAttributes.java': `package android.media; public class AudioAttributes { public static final int USAGE_MEDIA=1,USAGE_ASSISTANCE_NAVIGATION_GUIDANCE=12,CONTENT_TYPE_SPEECH=1;public static class Builder { public Builder setUsage(int x){return this;} public Builder setContentType(int x){return this;}public AudioAttributes build(){return new AudioAttributes();} } }`,
 'android/media/MediaPlayer.java': `package android.media; import android.content.Context;import android.os.*;import java.io.*;import java.util.*; public class MediaPlayer {
 public interface OnPreparedListener{void onPrepared(MediaPlayer p);}public interface OnCompletionListener{void onCompletion(MediaPlayer p);}public interface OnErrorListener{boolean onError(MediaPlayer p,int a,int b);}
 public static final List<MediaPlayer> all=new ArrayList<>();public static int playing=0,maxPlaying=0;public boolean started=false,released=false;public float volume=1;public String source="";
 OnPreparedListener prep;OnCompletionListener done;OnErrorListener error;public MediaPlayer(){all.add(this);} public static MediaPlayer create(Context c,int id,AudioAttributes a,int n){MediaPlayer p=new MediaPlayer();p.source="raw:"+id;return p;}
 public void setAudioAttributes(AudioAttributes a){}public void setDataSource(FileDescriptor f,long o,long l){source=android.content.res.AssetFileDescriptor.last;}public void setVolume(float l,float r){volume=l;}public void setLooping(boolean b){}
 public void setOnPreparedListener(OnPreparedListener x){prep=x;}public void setOnCompletionListener(OnCompletionListener x){done=x;}public void setOnErrorListener(OnErrorListener x){error=x;}
 public void prepareAsync(){new Handler(Looper.getMainLooper()).post(()->{if(!released&&prep!=null)prep.onPrepared(this);});}public void start(){if(released)throw new IllegalStateException();if(!started){started=true;playing++;maxPlaying=Math.max(maxPlaying,playing);if(playing>1)throw new AssertionError("overlapping voices");}}
 public void seekTo(int p){} public void pause(){if(started){started=false;playing--;}}public void stop(){pause();}public void reset(){pause();}public boolean isPlaying(){return started;}public void release(){pause();released=true;}public void complete(){pause();if(done!=null)done.onCompletion(this);} public static MediaPlayer current(){return all.stream().filter(p->p.started).findFirst().orElse(null);} }`,
 'com/getcapacitor/JSObject.java': `package com.getcapacitor;import java.util.*; public class JSObject extends HashMap<String,Object>{ public JSObject put(String k,Object v){super.put(k,v);return this;}public double optDouble(String k,double d){return get(k) instanceof Number n?n.doubleValue():d;}public int optInt(String k,int d){return get(k) instanceof Number n?n.intValue():d;}public long optLong(String k,long d){return get(k) instanceof Number n?n.longValue():d;} }`,
 'com/getcapacitor/PluginCall.java': `package com.getcapacitor; public class PluginCall {public JSObject data=new JSObject(),result;public String rejected;public JSObject getData(){return data;}public Boolean getBoolean(String k,Boolean d){return data.get(k) instanceof Boolean b?b:d;}public String getString(String k,String d){return data.get(k) instanceof String s?s:d;}public String getString(String k){return getString(k,null);}public void resolve(JSObject r){result=r;}public void resolve(){result=new JSObject();}public void reject(String s){rejected=s;} }`,
 'com/getcapacitor/Plugin.java': `package com.getcapacitor;import android.content.Context;public class Plugin {public static Context context;public Context getContext(){return context;}public void load(){}public void notifyListeners(String e,JSObject d){}protected void handleOnPause(){}protected void handleOnResume(){}protected void handleOnDestroy(){} }`,
 'com/getcapacitor/PluginMethod.java': `package com.getcapacitor;import java.lang.annotation.*;@Retention(RetentionPolicy.RUNTIME)@Target(ElementType.METHOD)public @interface PluginMethod{}`,
 'com/getcapacitor/annotation/CapacitorPlugin.java': `package com.getcapacitor.annotation;import java.lang.annotation.*;@Retention(RetentionPolicy.RUNTIME)@Target(ElementType.TYPE)public @interface CapacitorPlugin{String name();}`,
 'com/nvu/operacional/R.java': `package com.nvu.operacional;public class R {public static class raw {public static int nvu_ready_voice_pt_br=1,nvu_trip_completed_voice_pt_br=2,nvu_pause_alert_voice_pt_br=3,nvu_gto_automated_start_voice_pt_br=4;}}`,
 'com/nvu/operacional/VoiceTest.java': `package com.nvu.operacional;
 import android.content.*;import android.os.*;import android.media.*;import com.getcapacitor.*;import java.util.function.LongSupplier;
 public class VoiceTest {
 static int checks=0;static void ck(boolean x,String message){if(!x)throw new AssertionError(message);checks++;System.out.println("PASS "+message);}
 static class C implements NvuVoicePlayback.Callback{int starts,ends;boolean played,failed;public void started(){starts++;}public void finished(boolean p,boolean f){ends++;played=p;failed=f;}}
 public static void main(String[] args){Context c=new Context();Plugin.context=c;LongSupplier wall=()->1700000000000L+SystemClock.now;
 NvuAudioManager legacy=new NvuAudioManager(c,x->{});legacy.playReadyVoice("legacy-before-upgrade");ck(MediaPlayer.playing==1,"legacy phrase is playing before migration");
 NvuVoicePlayback q=new NvuVoicePlayback(c,wall);q.configure(true,"male",.65,"driver-a",null);Handler.flush();
 C first=new C();q.enqueue("event_trip_saved","one","web",3,wall.getAsLong()+20000,first);Handler.flush();ck(first.starts==0&&MediaPlayer.playing==1,"new channel waits for legacy phrase without interrupting it");
 MediaPlayer.current().complete();Handler.advance(150);ck(first.starts==1&&MediaPlayer.playing==1,"new channel starts after the legacy channel becomes free");
 MediaPlayer current=MediaPlayer.current();ck(current.source.endsWith("male/event_trip_saved.mp3"),"male playback uses the packaged approved asset");Handler.advance(300);ck(Math.abs(current.volume-.65)<.001,"volume is local to the player (after the short fade-in)");
 q.configure(true,"female",.4,"driver-a",null);Handler.flush();ck(MediaPlayer.current()==current&&first.ends==0,"changing voice never cuts the active phrase");
 C queued=new C(),urgent=new C();q.enqueue("event_new_job","two","web",2,wall.getAsLong()+20000,queued);Handler.flush();q.enqueue("event_trip_failed","three","web",4,wall.getAsLong()+20000,urgent);Handler.flush();
 ck(queued.ends==1&&!queued.played&&urgent.starts==0&&MediaPlayer.current()==current,"one pending slot, higher priority replaces only waiting speech");
 current.complete();Handler.advance(7999);ck(urgent.starts==0,"eight-second silence is respected");Handler.advance(1);ck(urgent.starts==1&&MediaPlayer.current().source.endsWith("female/event_trip_failed.mp3"),"next phrase uses the newly selected female voice");
 MediaPlayer.current().complete();Handler.flush();C replay=new C();q.enqueue("event_trip_failed","three","web",4,wall.getAsLong()+20000,replay);Handler.flush();ck(replay.starts==0&&replay.ends==1,"duplicate event cannot replay");
 Handler.advance(8000);C longClip=new C(),expired=new C();q.enqueue("event_job_started","four","web",3,wall.getAsLong()+20000,longClip);Handler.flush();q.enqueue("event_trip_saved","five","web",3,wall.getAsLong()+1000,expired);Handler.flush();Handler.advance(1500);MediaPlayer.current().complete();Handler.flush();ck(expired.starts==0&&expired.ends==1,"a stale waiting confirmation expires");
 Handler.advance(8000);C beforeMute=new C();q.enqueue("driver_greeting_1","six","web",1,wall.getAsLong()+20000,beforeMute);Handler.flush();q.configure(false,"female",.4,"driver-a",null);Handler.flush();ck(MediaPlayer.playing==0&&beforeMute.ends==1,"mute stops playback explicitly");
 C muted=new C();q.enqueue("event_new_job","seven","web",2,wall.getAsLong()+20000,muted);Handler.flush();ck(muted.starts==0&&muted.ends==1,"muted automation does not speak");
 q.configure(true,"male",.75,"driver-a",null);Handler.flush();Handler.advance(8000);C nativeClip=new C();q.enqueue("event_pro_ready","eight","automation:a",3,wall.getAsLong()+20000,nativeClip);Handler.flush();q.stopWeb(null);Handler.flush();ck(nativeClip.starts==1&&nativeClip.ends==0,"backgrounding the WebView does not stop an automation voice");q.cancelOwner("automation:a");Handler.flush();ck(nativeClip.ends==1,"stopping the owning service releases only its speech");
 Handler.advance(8000);C ctxA=new C();q.enqueue("ctx_driver_progress_50","ctx-a","web",3,wall.getAsLong()+20000,ctxA);Handler.flush();ck(ctxA.starts==1&&MediaPlayer.current().source.endsWith("male/ctx_driver_progress_50.mp3"),"contextual clips are whitelisted and play from the same bundled folder");
 MediaPlayer.current().complete();Handler.flush();C ctxB=new C();q.enqueue("ctx_driver_progress_75","ctx-b","web",3,wall.getAsLong()+20000,"ctx-b",true,ctxB);Handler.flush();ck(ctxB.starts==1,"a chained summary part follows without the eight-second gap");
 MediaPlayer.current().complete();Handler.flush();C ctxC=new C();q.enqueue("ctx_driver_progress_90","ctx-c","web",3,wall.getAsLong()+20000,ctxC);Handler.flush();ck(ctxC.starts==0,"an ordinary automatic clip still waits for the gap");Handler.advance(8000);ck(ctxC.starts==1,"and plays after it");MediaPlayer.current().complete();Handler.flush();
 ck(NvuVoicePlayback.validCue("ctx_driver_progress_90")&&!NvuVoicePlayback.validCue("ctx_not_in_the_roteiro")&&!NvuVoicePlayback.validCue("ctx_../x"),"the closed contextual whitelist accepts only roteiro ids");
 C invalid=new C();q.enqueue("../../secret","bad","web",3,wall.getAsLong()+20000,invalid);Handler.flush();ck(invalid.ends==1&&invalid.starts==0,"paths outside the clip whitelist are refused");
 ck(NvuVoicePlayback.get(c)==NvuVoicePlayback.get(c),"all native services resolve one process-wide singleton");
 NvuVoicePlugin plugin=new NvuVoicePlugin();plugin.load();Handler.flush();PluginCall call=new PluginCall();call.data.put("cue","../bad");call.data.put("token","invalid");plugin.play(call);ck(call.rejected!=null,"Capacitor plugin validates clip ids before playback");
 // ───── v107: chamada, silencioso, Não perturbe, foco de áudio, entrada suave e volume por fala
 AudioManager am=c.audio;android.app.NotificationManager nm=c.notifications;Handler.advance(8000);
 am.mode=AudioManager.MODE_IN_CALL;C inCall=new C(),inCallEssential=new C();
 q.enqueue("event_new_job","call-a","web",2,wall.getAsLong()+20000,inCall);Handler.flush();q.enqueue("event_trip_saved","call-b","web",3,wall.getAsLong()+20000,inCallEssential);Handler.flush();
 ck(inCall.starts==0&&inCall.ends==1&&inCallEssential.starts==0&&inCallEssential.ends==1,"nothing speaks during a phone call, not even essential clips");
 am.mode=AudioManager.MODE_NORMAL;am.ringer=AudioManager.RINGER_MODE_VIBRATE;Handler.advance(8000);
 C silent=new C(),silentEssential=new C();q.enqueue("event_new_job","sil-a","web",2,wall.getAsLong()+20000,silent);Handler.flush();ck(silent.starts==0&&silent.ends==1,"silent or vibrate mode keeps automatic clips quiet");
 q.enqueue("event_trip_saved","sil-b","web",3,wall.getAsLong()+20000,silentEssential);Handler.flush();ck(silentEssential.starts==1,"but Pro trip confirmations still speak");MediaPlayer.current().complete();Handler.flush();
 am.ringer=AudioManager.RINGER_MODE_NORMAL;nm.filter=2;Handler.advance(8000);
 C dnd=new C();q.enqueue("event_job_started","dnd-a","web",3,wall.getAsLong()+20000,dnd);Handler.flush();ck(dnd.starts==0&&dnd.ends==1,"Do Not Disturb keeps automatic clips quiet");
 q.configure(true,"male",.75,"driver-a","complete",false,null);Handler.flush();C ignoring=new C();q.enqueue("event_job_started","dnd-b","web",3,wall.getAsLong()+20000,ignoring);Handler.flush();ck(ignoring.starts==1,"with the option off, the clip speaks even in Do Not Disturb");MediaPlayer.current().complete();Handler.flush();
 q.configure(true,"male",.75,"driver-a","complete",true,null);Handler.flush();nm.filter=1;
 Handler.advance(8000);am.requests=0;am.abandons=0;C focused=new C();q.enqueue("event_new_job","foc-a","web",2,wall.getAsLong()+20000,focused);Handler.flush();
 ck(focused.starts==1&&am.requests==1,"speech asks for a ducking audio focus (other apps' music lowers)");MediaPlayer.current().complete();Handler.flush();ck(am.abandons==1,"the focus is released when the phrase ends");
 Handler.advance(8000);am.focusResult=AudioManager.AUDIOFOCUS_REQUEST_FAILED;C denied=new C();q.enqueue("event_new_job","foc-b","web",2,wall.getAsLong()+20000,denied);Handler.flush();ck(denied.starts==0&&denied.ends==1&&MediaPlayer.playing==0,"a denied audio focus (another app owns the audio) means no speech");
 am.focusResult=AudioManager.AUDIOFOCUS_REQUEST_GRANTED;Handler.advance(8000);C lost=new C();q.enqueue("event_new_job","foc-c","web",2,wall.getAsLong()+20000,lost);Handler.flush();ck(lost.starts==1,"phrase starts when the focus is granted");
 am.listener.onAudioFocusChange(AudioManager.AUDIOFOCUS_LOSS);Handler.flush();ck(MediaPlayer.playing==0&&lost.ends==1,"losing the focus (a call, another voice) stops the phrase");
 Handler.advance(8000);C fade=new C();q.enqueue("event_new_job","fade-a","web",2,wall.getAsLong()+20000,"fade-a",false,false,Float.valueOf(.16f),fade);Handler.flush();
 MediaPlayer fadePlayer=MediaPlayer.current();ck(fade.starts==1&&fadePlayer.volume<.05,"a phrase fades in instead of starting at full level");Handler.advance(300);ck(Math.abs(fadePlayer.volume-.16)<.001,"and reaches the per-phrase volume (ceiling and category already applied)");MediaPlayer.current().complete();Handler.flush();
 // ───── v120: acompanhamento da operação (25/50/75/100%) no Modo Pro, falado pelo canal nativo com o app em segundo plano
 ck(NvuVoicePlayback.milestoneFor(1,2,8,false,false).cue.equals("ctx_driver_progress_25")&&NvuVoicePlayback.milestoneFor(3,4,8,false,false).cue.equals("ctx_driver_progress_50"),"25% and 50% are announced with the approved clips");
 ck(NvuVoicePlayback.milestoneFor(1,7,8,false,false).percent==75&&NvuVoicePlayback.milestoneFor(1,7,8,false,false).cue.equals("ctx_driver_progress_75"),"a jump across several marks announces only the highest");
 ck(NvuVoicePlayback.milestoneFor(7,8,8,false,false).cue.equals("ctx_driver_ready_to_finish")&&NvuVoicePlayback.milestoneFor(7,8,8,true,false).cue.equals("ctx_driver_done_generic"),"100% is goal reached, or finished when the server already closed the work");
 ck(NvuVoicePlayback.milestoneFor(2,3,8,false,false)==null&&NvuVoicePlayback.milestoneFor(5,5,8,false,false)==null&&NvuVoicePlayback.milestoneFor(5,4,8,false,false)==null&&NvuVoicePlayback.milestoneFor(0,1,0,false,false)==null&&NvuVoicePlayback.milestoneFor(7,9,8,false,false)==null,"no mark crossed, no progress, regression, no total or impossible count stay silent");
 ck(NvuVoicePlayback.milestoneFor(1,2,8,false,true)==null&&NvuVoicePlayback.milestoneFor(7,8,8,false,true)!=null,"quiet mode keeps only the completion");
 Handler.advance(8000);MediaPlayer.current();
 NvuVoicePlayback.progressMilestone(c,"driver-a","co-1","job-1",1,2,8,false);Handler.flush();
 ck(MediaPlayer.playing==1&&MediaPlayer.current().source.endsWith("male/ctx_driver_progress_25.mp3"),"a confirmed Pro trip that crosses 25% speaks the 25% clip");
 MediaPlayer.current().complete();Handler.flush();int before=MediaPlayer.all.size();
 NvuVoicePlayback.progressMilestone(c,"driver-a","co-1","job-1",1,2,8,false);Handler.flush();Handler.advance(8000);
 ck(MediaPlayer.all.size()==before&&MediaPlayer.playing==0,"the same mark of the same work never speaks twice");
 NvuVoicePlayback.progressMilestone(c,"driver-b","co-1","job-1",3,4,8,false);Handler.flush();Handler.advance(8000);
 ck(MediaPlayer.all.size()==before,"another account never hears this driver's mark");
 ck(!NvuVoicePlayback.webVisible,"until the app reports it is in front, no interface is assumed (a process recreated only for the Pro service has none)");
 NvuVoicePlayback.webVisible=true;NvuVoicePlayback.progressMilestone(c,"driver-a","co-1","job-1",7,8,8,true);Handler.flush();Handler.advance(8000);
 ck(MediaPlayer.all.size()==before,"with the app in front, the finished work is spoken by the app (richer phrase), not natively");
 NvuVoicePlayback.webVisible=false;NvuVoicePlayback.progressMilestone(c,"driver-a","co-1","job-1",7,8,8,true);Handler.flush();
 ck(MediaPlayer.playing==1&&MediaPlayer.current().source.endsWith("male/ctx_driver_done_generic.mp3"),"with the app in the background, the finished work is announced natively");
 MediaPlayer.current().complete();Handler.flush();Handler.advance(8000);
 NvuVoicePlayback.get(c).setFollowUp(false);Handler.flush();int off=MediaPlayer.all.size();NvuVoicePlayback.progressMilestone(c,"driver-a","co-1","job-2",3,4,8,false);Handler.flush();Handler.advance(8000);
 ck(MediaPlayer.all.size()==off,"turning the follow-up off silences the marks");NvuVoicePlayback.get(c).setFollowUp(true);Handler.flush();NvuVoicePlayback.webVisible=true;
 // ───── v123: duas confirmações do Modo Pro seguidas esperam em fila (antes a segunda apagava a primeira)
 Handler.advance(20000);C busyWeb=new C(),proSaved=new C(),proMark=new C();q.enqueue("event_new_job","busy-a","web",2,wall.getAsLong()+60000,busyWeb);Handler.flush();ck(busyWeb.starts==1,"a spoken phrase is in progress");
 q.enqueue("event_trip_saved","pro-saved","automation:confirmed",3,wall.getAsLong()+60000,"pro-saved",false,true,null,proSaved);Handler.flush();
 q.enqueue("ctx_driver_progress_75","pro-mark","automation:milestone",3,wall.getAsLong()+60000,"pro-mark",true,false,null,proMark);Handler.flush();
 ck(proSaved.ends==0&&proMark.ends==0,"both Pro confirmations wait; neither erases the other");
 MediaPlayer.current().complete();Handler.advance(8200);ck(proSaved.starts==1&&MediaPlayer.current().source.endsWith("male/event_trip_saved.mp3"),"the trip confirmation speaks first");
 MediaPlayer.current().complete();Handler.flush();ck(proMark.starts==1&&MediaPlayer.current().source.endsWith("male/ctx_driver_progress_75.mp3"),"and the progress mark follows right after it");MediaPlayer.current().complete();Handler.flush();
 // ───── v124: Modo Pro com o jogo à frente — silencioso/vibrar, Não perturbe, foco de áudio negado ou tomado pelo jogo
 Handler.advance(20000);NvuVoicePlayback.webVisible=false;am.ringer=AudioManager.RINGER_MODE_VIBRATE;
 NvuVoicePlayback.progressMilestone(c,"driver-a","co-1","job-9",1,2,8,false);Handler.flush();
 ck(MediaPlayer.playing==1&&MediaPlayer.current().source.endsWith("male/ctx_driver_progress_25.mp3"),"the progress mark is a Pro confirmation: it speaks even with the phone on vibrate");
 MediaPlayer.current().complete();Handler.flush();Handler.advance(8000);am.ringer=AudioManager.RINGER_MODE_NORMAL;nm.filter=2;
 NvuVoicePlayback.progressMilestone(c,"driver-a","co-1","job-9",3,4,8,false);Handler.flush();
 ck(MediaPlayer.playing==1&&MediaPlayer.current().source.endsWith("male/ctx_driver_progress_50.mp3"),"and in Do Not Disturb");
 MediaPlayer.current().complete();Handler.flush();Handler.advance(8000);nm.filter=1;am.focusResult=AudioManager.AUDIOFOCUS_REQUEST_FAILED;
 NvuVoicePlayback.progressMilestone(c,"driver-a","co-1","job-9",5,6,8,false);Handler.flush();
 ck(MediaPlayer.playing==1&&MediaPlayer.current().source.endsWith("male/ctx_driver_progress_75.mp3"),"the game or the system denying the audio focus does not silence a Pro confirmation");
 ck(String.valueOf(NvuVoicePlayback.get(c).status().get("lastDecision")).contains("Falou o marco de 75%"),"the last Pro announcement is recorded for diagnostics");
 am.listener.onAudioFocusChange(AudioManager.AUDIOFOCUS_LOSS);Handler.flush();
 ck(MediaPlayer.playing==1,"the game taking the audio focus back does not cut a Pro confirmation in the middle");
 am.mode=AudioManager.MODE_IN_CALL;am.listener.onAudioFocusChange(AudioManager.AUDIOFOCUS_LOSS_TRANSIENT);Handler.flush();
 ck(MediaPlayer.playing==0,"but a phone call still stops it");am.mode=AudioManager.MODE_NORMAL;am.focusResult=AudioManager.AUDIOFOCUS_REQUEST_GRANTED;Handler.advance(8000);
 am.mode=AudioManager.MODE_IN_CALL;int callBefore=MediaPlayer.all.size();NvuVoicePlayback.progressMilestone(c,"driver-a","co-1","job-9",7,8,8,false);Handler.flush();
 ck(MediaPlayer.all.size()==callBefore,"and nothing Pro speaks while a call is in progress");am.mode=AudioManager.MODE_NORMAL;
 ck(String.valueOf(NvuVoicePlayback.get(c).status().get("lastDecision")).contains("não tocou"),"a mark that stayed silent records why");
 NvuVoicePlayback.get(c).setFollowUp(false);Handler.flush();NvuVoicePlayback.progressMilestone(c,"driver-a","co-1","job-10",1,2,8,false);Handler.flush();
 ck(String.valueOf(NvuVoicePlayback.get(c).status().get("lastDecision")).contains("Acompanhamento contextual está desligado"),"and the follow-up switch is named when it is the reason");NvuVoicePlayback.get(c).setFollowUp(true);Handler.flush();NvuVoicePlayback.webVisible=true;
 ck(MediaPlayer.maxPlaying==1,"no native or legacy speech ever overlapped");legacy.release();System.out.println("VOICE_NATIVE_JVM_PASS "+checks);
 } }`,
};
try {
  for (const [name, content] of Object.entries(files)) { const target = path.join(tmp, name); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, content); }
  const actual = ['NvuVoicePlayback.java', 'NvuVoicePlugin.java', 'NvuAudioManager.java', 'NvuVoiceContextCues.java'].map(name => path.join(root, 'android/app/src/main/java/com/nvu/operacional', name));
  const sources = Object.keys(files).map(name => path.join(tmp, name));
  for (const [command, args] of [['javac', ['--release', '21', '-d', path.join(tmp, 'classes'), ...sources, ...actual]],
    ['java', ['-Dnvu.root=' + root, '-cp', path.join(tmp, 'classes'), 'com.nvu.operacional.VoiceTest']]]) {
    const result = spawnSync(command, args, { cwd: root, encoding: 'utf8', timeout: 60_000 });
    process.stdout.write(result.stdout || ''); process.stderr.write(result.stderr || '');
    assert.equal(result.error, undefined); assert.equal(result.status, 0, command + ' failed');
  }
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
