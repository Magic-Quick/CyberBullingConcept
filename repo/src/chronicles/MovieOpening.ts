import '../../../interactive_game/shared/notice.css';
import { Application, Assets, Container, Sprite, Text, TextStyle, Texture } from 'pixi.js';
import { getImageUrl, getIntroVideoUrl } from '../assetsManager';
import { SFX } from '../SoundEffects';
import type { OpeningConfig } from './model';
import { openingSourceTime } from './openingTiming';
/** An opening may end before the series title: then it has no such logo. */
const logoKeys=(s:OpeningConfig):string[]=>[s.skullLogoKey,s.studioLogoKey,s.seriesLogoKey].filter((key):key is string=>Boolean(key));
export class MovieOpening {
  readonly element=document.createElement('div');
  private _introContainer=new Container();
  private notice = document.createElement('div');
  private noticeText = document.createElement('span');
  private typed = document.createTextNode('');
  private pending = document.createElement('span');
  private lastTyped = -1;
  private _introLogoSprite!:Sprite;private _introRealLogoSprite!:Sprite;private _introStudiosText!:Text;private _introPresentsText!:Text;private _introSeriesContainer!:Container;private _introSeriesLogoSprite!:Sprite;private _introSeriesSubtitle!:Text;private _introCycleSubtitle!:Text;
  private _introLogoBaseScale=.2;private _introLogoBaseY=0;private _introFontScale=1;
  private _lastSeriesSubCharCount=-1;private _lastPresentsCharCount=-1;
  private _introGlitchSoundPlayed1=false;private _introGlitchSoundPlayed2=false;private _introAmbientStarted=false;
  private _videoElement=document.createElement('video');private _videoPlayPending=false;
  private _introProfile:OpeningConfig;private _isPlaying=false;private suppressSound=false;
  private phaseLabel=document.createElement('div');
  static async create(settings:OpeningConfig):Promise<MovieOpening>{
    await document.fonts.load('20px "Share Tech Mono"');
    const textures=new Map<string,Texture>();
    await Promise.all(logoKeys(settings).map(async key=>{const url=getImageUrl(key);if(!url)throw new Error('Не найден исходный логотип: '+key);textures.set(key,await Assets.load<Texture>(url));}));
    const app=new Application();await app.init({autoStart:false,backgroundAlpha:0,antialias:true,autoDensity:true,resolution:Math.min(devicePixelRatio||1,2)});
    app.ticker.stop();
    return new MovieOpening(app,textures,settings);
  }
  private texture(key:string):Texture{return this.textures.get(key)??Texture.EMPTY;}
  private constructor(private app:Application,private textures:Map<string,Texture>,private settings:OpeningConfig){
    this._introProfile=settings;this.element.className='movie-opening';this.element.hidden=true;
    this._videoElement.src=getIntroVideoUrl();this._videoElement.loop=true;this._videoElement.muted=true;this._videoElement.playsInline=true;this._videoElement.preload='auto';
    this.phaseLabel.className='movie-opening-access';this.phaseLabel.setAttribute('role','img');
    this.element.append(this._videoElement,app.canvas,this.phaseLabel);app.stage.addChild(this._introContainer);
    this.notice.className = 'playbox-notice';
    this.notice.setAttribute('aria-hidden', 'true');
    const heading = document.createElement('strong');
    heading.textContent = 'Дисклеймер';
    // Preserve the full paragraph's balanced line breaks while revealing its prefix.
    this.pending.style.visibility = 'hidden';
    this.pending.textContent = settings.disclaimerText;
    this.noticeText.append(this.typed, this.pending);
    this.notice.append(heading, this.noticeText);
    this.element.append(this.notice);
    // 1. Skull Logo sprite
    this._introLogoSprite = new Sprite(this.texture(settings.skullLogoKey));
    this._introLogoSprite.anchor.set(0.5);
    this._introLogoSprite.alpha = 0;
    this._introContainer.addChild(this._introLogoSprite);
    this._introRealLogoSprite = new Sprite(this.texture(settings.studioLogoKey));
    this._introRealLogoSprite.anchor.set(0.5);
    this._introRealLogoSprite.alpha = 0;
    this._introContainer.addChild(this._introRealLogoSprite);
    // 2. STUDIOS text (no square brackets, tighter letter spacing)
    const studiosStyle = new TextStyle({
      fontFamily: ['Share Tech Mono', 'monospace'],
      fontSize: 34,
      fontWeight: 'bold',
      fill: '#ffffff',
      letterSpacing: 4,
      dropShadow: { alpha: 0.95, blur: 18, color: '#ff5e1a', distance: 0 },
    });
    this._introStudiosText = new Text({ text: settings.studiosText, style: studiosStyle });
    this._introStudiosText.anchor.set(0.5);
    this._introStudiosText.alpha = 0;
    this._introContainer.addChild(this._introStudiosText);
    // 3. PRESENTS text (no square brackets, tighter letter spacing)
    const presentsStyle = new TextStyle({
      fontFamily: ['Share Tech Mono', 'monospace'],
      fontSize: 22,
      fontWeight: 'bold',
      fill: '#00f5d4',
      letterSpacing: 4,
      dropShadow: { alpha: 0.95, blur: 16, color: '#00f5d4', distance: 0 },
    });
    this._introPresentsText = new Text({ text: '', style: presentsStyle });
    this._introPresentsText.anchor.set(0.5);
    this._introPresentsText.alpha = 0;
    this._introContainer.addChild(this._introPresentsText);
    // 4. Series Title & Subtitle container (massive movie title card with custom logo!)
    this._introSeriesContainer = new Container();
    this._introSeriesContainer.alpha = 0;
    this._introContainer.addChild(this._introSeriesContainer);
    this._introSeriesLogoSprite = new Sprite(this.texture(settings.seriesLogoKey??''));
    this._introSeriesLogoSprite.anchor.set(0.5);
    this._introSeriesContainer.addChild(this._introSeriesLogoSprite);
    const seriesSubStyle = new TextStyle({
      fontFamily: ['Share Tech Mono', 'monospace'],
      fontSize: 18,
      fontWeight: 'bold',
      fill: '#00f5d4',
      letterSpacing: 4,
      dropShadow: { alpha: 0.9, blur: 10, color: '#00f5d4', distance: 0 },
    });
    this._introSeriesSubtitle = new Text({ text: settings.seriesSubtitle??'', style: seriesSubStyle });
    this._introSeriesSubtitle.anchor.set(0.5);
    this._introSeriesContainer.addChild(this._introSeriesSubtitle);
    const cycleSubStyle = new TextStyle({
      fontFamily: ['Share Tech Mono', 'monospace'],
      fontSize: 32,
      fontWeight: 'bold',
      fill: '#00f5d4',
      letterSpacing: 8,
      dropShadow: { alpha: 0.95, blur: 16, color: '#00f5d4', distance: 0 },
    });
    this._introCycleSubtitle = new Text({ text: settings.cycleText??'', style: cycleSubStyle });
    this._introCycleSubtitle.anchor.set(0.5);
    this._introCycleSubtitle.alpha = 0;
    this._introContainer.addChild(this._introCycleSubtitle);
  }
  setConfig(settings:OpeningConfig):void{if(this.settings===settings)return;this.settings=settings;this.lastTyped=-1;this._introProfile=settings;this._introLogoSprite.texture=this.texture(settings.skullLogoKey);this._introRealLogoSprite.texture=this.texture(settings.studioLogoKey);this._introSeriesLogoSprite.texture=this.texture(settings.seriesLogoKey??'');this._introStudiosText.text=settings.studiosText;this._introCycleSubtitle.text=settings.cycleText??'';this.resize(this.app.renderer.width,this.app.renderer.height);for(const key of logoKeys(settings)){const url=getImageUrl(key);if(url&&!this.textures.has(key))void Assets.load<Texture>(url).then(texture=>{this.textures.set(key,texture);if(this.settings===settings){this._introLogoSprite.texture=this.texture(settings.skullLogoKey);this._introRealLogoSprite.texture=this.texture(settings.studioLogoKey);this._introSeriesLogoSprite.texture=this.texture(settings.seriesLogoKey??'');this.resize(this.app.renderer.width,this.app.renderer.height);}}).catch(()=>{});}}
  render(time:number,playing:boolean,seek=false):void{time=openingSourceTime(this.settings,time);this._isPlaying=playing;this.suppressSound=seek;this._introRealLogoSprite.alpha=0;this._updateIntroTimeline(time);const phase=time<this.settings.disclaimerFadeEnd?'disclaimer':time<9?'stars':time<13?'skull':time<this.settings.logoFadeOutTime?'studios':time<this.settings.titleDropTime?'stars':time<this.settings.cycleStartTime?'series':'cycle';this.element.dataset.openingPhase=phase;this.phaseLabel.setAttribute('aria-label',(phase==='disclaimer'?this.settings.disclaimerText:phase==='skull'||phase==='studios'?'PLAYBOX STUDIOS PRESENTS':phase==='series'?this.settings.seriesSubtitle:phase==='cycle'?this.settings.cycleText:'Космическая заставка')??'');if(!playing)this._videoElement.pause();if(!this.element.hidden)this.app.render();}
  resize(w:number,h:number):void{if(w<=0||h<=0)return;this.app.renderer.resize(w,h);const isPortrait=h>w;
    this._introContainer.position.set(w / 2, h / 2);
    const refDim = isPortrait ? Math.min(w / 414, h / 736) : Math.min(w / 1280, h / 720);
    const fontScale = Math.max(0.35, Math.min(1.25, refDim));
    this._introFontScale = fontScale;
    // Playbox Skull Logo & Subtitles: Larger, responsive, minimal gap between Studios and Presents
    const logoMaxH = isPortrait ? h * 0.44 : Math.min(480, h * 0.54);
    this._introLogoBaseScale = logoMaxH / 1536;
    this._introLogoBaseY = isPortrait ? -logoMaxH * 0.22 : -logoMaxH * 0.18;
    this._introLogoSprite.scale.set(this._introLogoBaseScale);
    this._introLogoSprite.position.set(0, this._introLogoBaseY);
    this._introRealLogoSprite.scale.set(this._introLogoBaseScale);
    this._introRealLogoSprite.position.set(0, this._introLogoBaseY);
    const studiosFontSize = Math.round((isPortrait ? 20 : 26) * fontScale);
    const presentsFontSize = Math.round((isPortrait ? 16 : 20) * fontScale);
    this._introStudiosText.style.fontSize = studiosFontSize;
    this._introStudiosText.style.letterSpacing = Math.round((isPortrait ? 3 : 5) * fontScale);
    this._introStudiosText.position.set(0, isPortrait ? logoMaxH * 0.34 : logoMaxH * 0.32);
    this._introPresentsText.style.fontSize = presentsFontSize;
    this._introPresentsText.style.letterSpacing = Math.round((isPortrait ? 3 : 5) * fontScale);
    this._introPresentsText.position.set(0, this._introStudiosText.position.y + Math.round((isPortrait ? 40 : 54) * fontScale));
    // Series Title Graphic Logo & Subtitle (Cinematic Scale, balanced typography)
    this._introSeriesContainer.position.set(0, isPortrait ? -30 : -15);
    const titleMaxW = isPortrait ? w * 0.90 : Math.min(w * 0.82, 920);
    const titleMaxH = isPortrait ? h * 0.34 : Math.min(h * 0.46, 420);
    const logoTex = this._introSeriesLogoSprite.texture;
    const texW = logoTex && logoTex.width > 0 ? logoTex.width : 913;
    const texH = logoTex && logoTex.height > 0 ? logoTex.height : 374;
    const titleScale = Math.min(titleMaxW / texW, titleMaxH / texH);
    this._introSeriesLogoSprite.scale.set(titleScale);
    this._introSeriesLogoSprite.position.set(0, 0);
    const logoRenderedH = texH * titleScale;
    // Subtitle "[ ХРОНИКИ ПРОДАКШН-КОВЧЕГА ]": Significantly enlarged to eliminate disparity with main logo
    const seriesSubFontSize = Math.round((isPortrait ? 16 : 22) * fontScale);
    this._introSeriesSubtitle.style.fontFamily = ['Share Tech Mono', 'monospace'];
    this._introSeriesSubtitle.style.fill = '#00f5d4';
    this._introSeriesSubtitle.style.fontSize = seriesSubFontSize;
    this._introSeriesSubtitle.style.letterSpacing = Math.round((isPortrait ? 3 : 5) * fontScale);
    this._introSeriesSubtitle.position.set(0, logoRenderedH / 2 + Math.round((isPortrait ? 28 : 42) * fontScale));
    // Cycle Subtitle "[ ЧЕТЫРНАДЦАТЫЙ ЦИКЛ ]": Responsive scale
    const cycleFontSize = Math.round((isPortrait ? 20 : 26) * fontScale);
    this._introCycleSubtitle.style.fontFamily = ['Share Tech Mono', 'monospace'];
    this._introCycleSubtitle.style.fill = '#00f5d4';
    this._introCycleSubtitle.style.fontSize = cycleFontSize;
    this._introCycleSubtitle.style.letterSpacing = Math.round((isPortrait ? 6 : 10) * fontScale);
    this._introCycleSubtitle.position.set(0, 0); // Center of screen after main logo disappears
  }
  stop():void{this.element.hidden=true;this._videoElement.pause();this._isPlaying=false;this.app.ticker.stop();}
  destroy():void{this.stop();this._videoElement.removeAttribute('src');this._videoElement.load();this.app.destroy(true,{children:true});this.element.remove();}
  private _updateIntroTimeline(currentTime: number): void {
    const t = currentTime;
    const currentTrackKey = this.settings.trackKey;
    if (!this._introProfile || this._introProfile.trackKey !== currentTrackKey) {
      this._introProfile = this.settings;
    }
    const profile = this._introProfile;
    const discStart = this.settings.disclaimerStart;
    const discHoldEnd = this.settings.disclaimerHoldEnd;
    const discFadeEnd = this.settings.disclaimerFadeEnd;
    // Ensure initial music is ignited once from second 0.0
    const introKey = profile.trackKey || this.settings.trackKey;
    if (this._isPlaying && !this._introAmbientStarted) {
      this._introAmbientStarted = true;
      // Music is owned by the project mixer.
    }
    // Derive the fade from the film clock so pause and seek are frame accurate.
    if (t < discFadeEnd) {
      this._videoElement.style.opacity = '0';
      this._videoElement.pause();
      const text = this.settings.disclaimerText;
      const duration = Math.max(0.01, this.settings.disclaimerTypeEnd - discStart);
      const count = Math.floor(text.length * Math.min(1, Math.max(0, (t - discStart) / duration)));
      if (count !== this.lastTyped) {
        this.typed.data = text.slice(0, count);
        this.pending.textContent = text.slice(count);
        // One recorded key per pair, never replay missed clicks after seeking.
        if (this._isPlaying && !this.suppressSound && this.lastTyped >= 0 &&
            Math.floor(count / 2) > Math.floor(this.lastTyped / 2)) {
          SFX.playTypewriterTick();
        }
        this.lastTyped = count;
      }
      const p = Math.max(0, Math.min(1, (t - discStart) / 0.7,
        (discFadeEnd - t) / Math.max(0.01, discFadeEnd - discHoldEnd)));
      this.notice.style.opacity = String(p * p * (3 - 2 * p));
      this._introLogoSprite.alpha = 0;
      this._introStudiosText.alpha = 0;
      this._introPresentsText.alpha = 0;
      this._introSeriesContainer.alpha = 0;
      this._introCycleSubtitle.alpha = 0;
    }
    // AFTER DISCLAIMER: MUSIC BEGINS AND STARS APPEAR! (t >= discFadeEnd)
    // All intro music cues and animations are based on mt = (t - discFadeEnd)
    // =========================================================================
    else if (profile.introEndTime <= discFadeEnd) {
      if (this._videoElement) {
        this._videoElement.style.opacity = '0';
        this._videoElement.pause();
      }
      this.notice.style.opacity = '0';
      this._introLogoSprite.alpha = 0;
      this._introRealLogoSprite.alpha = 0;
      this._introStudiosText.alpha = 0;
      this._introPresentsText.alpha = 0;
      this._introSeriesContainer.alpha = 0;
      this._introCycleSubtitle.alpha = 0;
    }
    else {
      this.notice.style.opacity = '0';
      const mt = t; // Continuous music timeline from 0.0s!
      // Stars & Cosmic video ignite!
      const postDisclaimerPoint = this.settings.timeMap?.find((p, i, arr) => i > 0 && arr[i - 1].sourceTime <= discFadeEnd && p.sourceTime > discFadeEnd && p.time - arr[i - 1].time <= 0.05);
      const starsStart = postDisclaimerPoint ? postDisclaimerPoint.sourceTime : discFadeEnd;
      const starsFadeIn = Math.min(1, Math.max(0, (t - starsStart) / 1.5));
      if (this._videoElement) {
        this._videoElement.style.opacity = String(starsFadeIn);
        if (this._isPlaying && this._videoElement.paused && !this._videoPlayPending) {
          this._videoPlayPending = true;
          this._videoElement.play().catch(() => {}).finally(() => {
            this._videoPlayPending = false;
          });
        } else if (!this._isPlaying && !this._videoElement.paused) {
          this._videoElement.pause();
        }
      }
      // Music begins from 0.0s (ignited once smoothly, not every frame!)
      if (this._isPlaying && !this._introAmbientStarted) {
        this._introAmbientStarted = true;
        // Music is owned by the project mixer.
      }
      // Phase 1 (in music): 7.8s - 9.0s: Space video background drift, ambient begins ("не сразу" - космическая пауза)
      if (mt < 9.0) {
        this._introLogoSprite.alpha = 0;
        this._introRealLogoSprite.alpha = 0;
        this._introGlitchSoundPlayed1 = false;
        this._introGlitchSoundPlayed2 = false;
        this._lastPresentsCharCount = -1;
        this._introStudiosText.alpha = 0;
        this._introPresentsText.alpha = 0;
        this._introSeriesContainer.alpha = 0;
        this._introCycleSubtitle.alpha = 0;
      }
      // Phase 2: 9.0s - 13.0s: Skull logo slowly and smoothly appears over space video ("плавно появлялось")
      else if (mt >= 9.0 && mt < 13.0) {
        const p = (mt - 9.0) / 4.0;
        const skullAlpha = Math.min(1, p);
        const scaleMul = 0.94 + p * 0.06;
        this._introLogoSprite.alpha = skullAlpha;
        this._introRealLogoSprite.alpha = 0;
        this._introLogoSprite.position.set(0, this._introLogoBaseY);
        this._introLogoSprite.scale.set(this._introLogoBaseScale * scaleMul);
        this._introStudiosText.alpha = 0;
        this._introPresentsText.alpha = 0;
        this._introSeriesContainer.alpha = 0;
        this._introCycleSubtitle.alpha = 0;
      }
      // Phase 3: 13.0s - 15.0s: "STUDIOS" glows into visibility
      else if (mt >= 13.0 && mt < 15.0) {
        this._introLogoSprite.alpha = 1;
        this._introRealLogoSprite.alpha = 0;
        this._introLogoSprite.position.set(0, this._introLogoBaseY);
        this._introLogoSprite.scale.set(this._introLogoBaseScale);
        const p = (mt - 13.0) / 2.0;
        this._introStudiosText.alpha = Math.min(1, p);
        this._introPresentsText.alpha = 0;
        this._introSeriesContainer.alpha = 0;
        this._introCycleSubtitle.alpha = 0;
      }
      // Phase 4: 15.0s - logoDisperseTime: Letters "PRESENTS" type out on screen, followed by double electric glitch!
      else if (mt >= 15.0 && mt < profile.logoDisperseTime) {
        this._introStudiosText.alpha = 1;
        const full = this.settings.presentsText;
        const typingSpan = 1.0;
        const p = Math.min(1, (mt - 15.0) / typingSpan);
        const chars = Math.floor(p * full.length);
        this._introPresentsText.text = full.substring(0, chars);
        if (chars !== this._lastPresentsCharCount) {
          if (chars > 0 && this._isPlaying && !this.suppressSound) SFX.playTypewriterTick();
          this._lastPresentsCharCount = chars;
        }
        this._introPresentsText.alpha = 1;
        this._introPresentsText.style.letterSpacing = Math.round(4 * this._introFontScale);
        // Double electric contact glitch AFTER "PRESENTS" is fully typed (mt >= 16.3s)
        // With calibrated delay between glitch 1 and glitch 2:
        // Glitch 1: 16.45s - 16.59s (140ms duration)
        // Delay between: 16.59s - 16.72s (130ms delay)
        // Glitch 2: 16.72s - 16.86s (140ms duration)
        if (mt < 16.40) {
          this._introGlitchSoundPlayed1 = false;
          this._introGlitchSoundPlayed2 = false;
        }
        const isGlitch1 = mt >= 16.45 && mt < 16.59;
        const isGlitch2 = mt >= 16.72 && mt < 16.86;
        if (isGlitch1) {
          if (!this._introGlitchSoundPlayed1) {
            this._introGlitchSoundPlayed1 = true;
            if(this._isPlaying&&!this.suppressSound)SFX.playElectricGlitch(1.35);
          }
          this._introLogoSprite.alpha = 0;
          this._introRealLogoSprite.alpha = 1;
          const jx = (Math.random() - 0.5) * 5;
          const jy = (Math.random() - 0.5) * 4;
          this._introRealLogoSprite.position.set(jx, this._introLogoBaseY + jy);
          this._introRealLogoSprite.scale.set(this._introLogoBaseScale);
        } else if (isGlitch2) {
          if (!this._introGlitchSoundPlayed2) {
            this._introGlitchSoundPlayed2 = true;
            if(this._isPlaying&&!this.suppressSound)SFX.playElectricGlitch(1.35);
          }
          this._introLogoSprite.alpha = 0;
          this._introRealLogoSprite.alpha = 1;
          const jx = (Math.random() - 0.5) * 5;
          const jy = (Math.random() - 0.5) * 4;
          this._introRealLogoSprite.position.set(jx, this._introLogoBaseY + jy);
          this._introRealLogoSprite.scale.set(this._introLogoBaseScale);
        } else {
          this._introLogoSprite.alpha = 1;
          this._introRealLogoSprite.alpha = 0;
          this._introLogoSprite.position.set(0, this._introLogoBaseY);
          this._introLogoSprite.scale.set(this._introLogoBaseScale);
        }
        if (mt < 16.3) {
          this._introGlitchSoundPlayed1 = false;
        }
        if (mt < 16.65) {
          this._introGlitchSoundPlayed2 = false;
        }
        this._introSeriesContainer.alpha = 0;
        this._introCycleSubtitle.alpha = 0;
      }
      // Phase 5: logoDisperseTime - logoFadeOutTime: Alien-style dispersion and slow fade out into the void
      else if (mt >= profile.logoDisperseTime && mt < profile.logoFadeOutTime) {
        const fadeDur = profile.logoFadeOutTime - profile.logoDisperseTime;
        const fade = Math.max(0, 1 - (mt - profile.logoDisperseTime) / fadeDur);
        this._introLogoSprite.alpha = fade;
        this._introRealLogoSprite.alpha = 0;
        this._introStudiosText.alpha = fade;
        this._introPresentsText.alpha = fade;
        this._introPresentsText.text = this.settings.presentsText;
        this._introPresentsText.style.letterSpacing = Math.round((4 + (mt - profile.logoDisperseTime) * 1.5) * this._introFontScale);
        this._introSeriesContainer.alpha = 0;
        this._introCycleSubtitle.alpha = 0;
      }
      // Phase 6: logoFadeOutTime - titleDropTime: THEATRICAL PAUSE IN THE VOID
      // Tension valley in audio, cosmic video drifts silently, audience holds breath
      else if (mt >= profile.logoFadeOutTime && mt < profile.titleDropTime) {
        this._introLogoSprite.alpha = 0;
        this._introRealLogoSprite.alpha = 0;
        this._introStudiosText.alpha = 0;
        this._introPresentsText.alpha = 0;
        this._introSeriesContainer.alpha = 0;
        this._introSeriesSubtitle.text = '';
        this._lastSeriesSubCharCount = -1;
        this._introCycleSubtitle.alpha = 0;
      }
      // Finale starfield + series logo ("Сыгравший в ящик") hanging on music peak
      if (mt >= 100.0) {
        this._introLogoSprite.alpha = 0;
        this._introRealLogoSprite.alpha = 0;
        this._introStudiosText.alpha = 0;
        this._introPresentsText.alpha = 0;
        this._introCycleSubtitle.alpha = 0;
        this._introSeriesSubtitle.text = '';
        const p = Math.min(1, Math.max(0, (mt - 188.0) / 1.0));
        this._introSeriesContainer.alpha = p;
        this._introSeriesContainer.scale.set(0.96 + p * 0.04);
      }
      // Phase 7: titleDropTime - titleFadeOutTime: MAIN TITLE STRIKE ON MUSICAL DROP!
      // Shows series title and animated typewriter subtitle
      else if (mt >= profile.titleDropTime && mt < profile.titleFadeOutTime) {
        this._introLogoSprite.alpha = 0;
        this._introRealLogoSprite.alpha = 0;
        this._introStudiosText.alpha = 0;
        this._introPresentsText.alpha = 0;
        // Smooth cinematic fade-in from void (2.0s - 2.5s)
        const isDesolate = profile.trackKey === 'desolate_cry';
        const fadeDuration = isDesolate ? 2.5 : 2.0;
        const p = Math.min(1, Math.max(0, (mt - profile.titleDropTime) / fadeDuration));
        const punchScale = 0.95 + p * 0.05;
        this._introSeriesContainer.alpha = p;
        this._introSeriesContainer.scale.set(punchScale);
        this._introCycleSubtitle.alpha = 0;
        // Subtitle typing letter-by-letter with typewriter tick sound
        const fullSubText = this.settings.seriesSubtitle??'';
        const typeStart = 28.0;
        const typeDuration = isDesolate ? 1.8 : 1.5;
        if (mt < typeStart) {
          this._introSeriesSubtitle.text = '';
          this._lastSeriesSubCharCount = -1;
        } else if (mt < typeStart + typeDuration) {
          const typeProg = (mt - typeStart) / typeDuration;
          const chars = Math.max(1, Math.min(fullSubText.length, Math.floor(typeProg * fullSubText.length)));
          const cursor = Math.floor(mt * 5) % 2 === 0 ? ' ▌' : '  ';
          this._introSeriesSubtitle.text = fullSubText.substring(0, chars) + cursor;
          if (chars !== this._lastSeriesSubCharCount) {
            if(this._isPlaying&&!this.suppressSound)SFX.playTypewriterTick();
            this._lastSeriesSubCharCount = chars;
          }
        } else {
          this._introSeriesSubtitle.text = fullSubText;
        }
      }
      // Phase 8: titleFadeOutTime - (titleFadeOutTime + 1.5): Main series logo dissolves completely into void
      else if (mt >= profile.titleFadeOutTime && mt < profile.titleFadeOutTime + 1.5) {
        this._introLogoSprite.alpha = 0;
        this._introRealLogoSprite.alpha = 0;
        this._introStudiosText.alpha = 0;
        this._introPresentsText.alpha = 0;
        this._introSeriesSubtitle.text = this.settings.seriesSubtitle??'';
        const dissolveDur = 1.5;
        const endFade = Math.max(0, 1 - (mt - profile.titleFadeOutTime) / dissolveDur);
        this._introSeriesContainer.alpha = endFade;
        this._introCycleSubtitle.alpha = 0;
      }
      // Phase 9: Pause in void after main logo is completely gone
      else if (mt >= profile.titleFadeOutTime + 1.5 && mt < profile.cycleStartTime) {
        this._introLogoSprite.alpha = 0;
        this._introRealLogoSprite.alpha = 0;
        this._introStudiosText.alpha = 0;
        this._introPresentsText.alpha = 0;
        this._introSeriesContainer.alpha = 0;
        this._introCycleSubtitle.alpha = 0;
      }
      // Phase 10: cycleStartTime - cycleFadeOutTime: "ЧЕТЫРНАДЦАТЫЙ ЦИКЛ" APPEARS IN CENTER OF SCREEN!
      else if (mt >= profile.cycleStartTime && mt < profile.cycleFadeOutTime) {
        this._introLogoSprite.alpha = 0;
        this._introRealLogoSprite.alpha = 0;
        this._introStudiosText.alpha = 0;
        this._introPresentsText.alpha = 0;
        this._introSeriesContainer.alpha = 0;
        const cycleFadeSpeed = 1.0;
        const cp = Math.min(1, (mt - profile.cycleStartTime) / cycleFadeSpeed);
        this._introCycleSubtitle.alpha = cp;
        // Gentle cinematic push forward (0.97 -> 1.03)
        const scaleP = 0.97 + Math.min(0.06, (mt - profile.cycleStartTime) * 0.012);
        this._introCycleSubtitle.scale.set(scaleP);
      }
      // Phase 11: cycleFadeOutTime - (cycleFadeOutTime + 1.5): "ЧЕТЫРНАДЦАТЫЙ ЦИКЛ" dissolves into void
      else if (mt >= profile.cycleFadeOutTime && mt < profile.cycleFadeOutTime + 1.5) {
        this._introLogoSprite.alpha = 0;
        this._introRealLogoSprite.alpha = 0;
        this._introStudiosText.alpha = 0;
        this._introPresentsText.alpha = 0;
        this._introSeriesContainer.alpha = 0;
        const dissolveDur = 1.5;
        const cycleFade = Math.max(0, 1 - (mt - profile.cycleFadeOutTime) / dissolveDur);
        this._introCycleSubtitle.alpha = cycleFade;
      }
      // Phase 12: Both dissolved; intro ambient resolves naturally in calm valley until introEndTime
      else if (mt >= profile.cycleFadeOutTime + 1.5 && mt < profile.introEndTime) {
        this._introLogoSprite.alpha = 0;
        this._introRealLogoSprite.alpha = 0;
        this._introStudiosText.alpha = 0;
        this._introPresentsText.alpha = 0;
        this._introSeriesContainer.alpha = 0;
        this._introCycleSubtitle.alpha = 0;
      }
      // Phase 13: introEndTime+: Seamless handover to Prologue (ambient plays down to quiet valley, then hands over)
      else if (mt >= profile.introEndTime) {
        // Route completion belongs to the project clock.
      }
    }
  }
}
