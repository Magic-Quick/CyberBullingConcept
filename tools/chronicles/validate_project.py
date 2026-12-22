"""Validate the authoring project before building; production never conceals missing voice."""
import argparse
import hashlib
import json
import math
from pathlib import Path
import re
import sys

ROOT=Path(__file__).resolve().parents[2]
PROJECT=ROOT/'repo/src/chronicles/default-project.md'

# Match the rejected management-card format, not story orders or the approved
# handoff about last week's homework. Editorial clip labels are private.
MANAGEMENT_CARD=re.compile(r'^\s*\[ДИРЕКТИВА\s+\d+\b|управленческ\w*\s+домашк|пруф\s+проверки\s*:|^\s*[•*-]?\s*(?:Кому|Что сделать)\s*:',re.I|re.M)

def audience_text_errors(project, speech):
    errors=[]
    def check(owner, text):
        if isinstance(text,str) and MANAGEMENT_CARD.search(text):
            errors.append('Management homework in audience text: '+owner)
    for uid, text in speech.items():check(uid,text)
    for u in project['utterances']:check(u['id'],u.get('subtitleText'))
    for clip in project['clips']:
        if clip.get('enabled') is False or clip['kind'] not in ('screen','nameplate','subtitle'):continue
        if clip['kind']=='screen' and str(clip.get('text','')).strip().casefold() in {'supercell','royal ark','роял арк'}:
            errors.append('Client name belongs in subtitleText, not a separate banner: '+clip['id'])
        for field in ('text','title'):check(clip['id']+'.'+field,clip.get(field))
    for scene in project['scenes']:check(scene['id']+'.title',scene.get('title'))
    for cue in project.get('navigation',[]):check(cue['id']+'.title',cue.get('title'))
    for stop in project['stops']:
        check(stop['id']+'.label',stop.get('label'))
        game=stop['game'];check(game['id']+'.question',game.get('question'))
        for option in game.get('options',[]):check(game['id']+'.'+option['id'],option.get('text'))
    return errors

def validate(path=PROJECT, allow_silent=False):
    """allow_silent: the New Year film plays lines without a usable recording as subtitles."""
    markdown=path.read_text(encoding='utf-8-sig').replace('\r\n','\n')
    configs=re.findall(r'^```chronicles-config\s*\n([\s\S]*?)^```\s*$',markdown,re.M)
    if len(configs)!=1:raise ValueError('Expected exactly one chronicles-config section')
    p=json.loads(configs[0]);speech_blocks=re.findall(r'^\[ГОЛОС ЛОРДА ([^\]]+)\]\s*\n([\s\S]*?)^\[КОНЕЦ РЕПЛИКИ\]',markdown,re.M);speech=dict(speech_blocks)
    errors=audience_text_errors(p,speech);pending=[]
    if len(speech_blocks)!=len(speech):errors.append('Duplicate authored voice IDs')
    if p.get('schemaVersion')!=1:errors.append('Unsupported schema version')
    for field in ['tracks','assets','utterances','scenes','clips','stops']:
        ids=[x['id'] for x in p[field]]
        if len(set(ids))!=len(ids):errors.append('Duplicate IDs: '+field)
    assets={a['id']:a for a in p['assets']};scenes={s['id']:s for s in p['scenes']};tracks={t['id']:t for t in p['tracks']};us={u['id']:u for u in p['utterances']}
    if set(speech)!=set(us):errors.append('Authored speech and metadata IDs differ')
    for uid,u in us.items():
        text=speech.get(uid,'').strip()
        if not text:errors.append('Empty voice: '+uid)
        digest=hashlib.sha256(text.encode('utf-8')).hexdigest()
        if u.get('textHash') and u['textHash']!=digest:errors.append('Stale authored text hash: '+uid)
        audio=assets.get(u.get('audioAssetId'))
        if not audio:pending.append(uid+': missing voice');continue
        if u.get('audioTextHash') and u['audioTextHash']!=digest:
            pending.append(uid+': stale voice')
            if allow_silent:continue
        duration=u.get('duration',0)
        if not isinstance(duration,(int,float)) or not math.isfinite(duration) or duration<=0:pending.append(uid+': missing real duration')
        words=u.get('words',[])
        if not words:pending.append(uid+': missing word alignment')
        elif [w['text'] for w in words]!=text.split():errors.append('Alignment text differs from source: '+uid)
        previous=0
        for word in words:
            start,end=word.get('start'),word.get('end')
            if not all(isinstance(v,(int,float)) and math.isfinite(v) for v in (start,end)):
                errors.append('Non-finite word timing: '+uid);break
            if start < previous-.001 or end<start or start<0 or end>duration+.12:
                errors.append('Invalid word interval: '+uid);break
            previous=start
    for asset in p['assets']:
        if asset.get('path'):
            target=(ROOT/asset['path']).resolve()
            if not target.is_relative_to(ROOT) or not target.is_file():errors.append('Missing/outside asset: '+asset['id'])
    for scene in p['scenes']:
        transition=scene.get('transition')
        if transition and (transition.get('type') not in ('cut','line_lr','line_rl','line_tb','circle_iris','circle_iris_corner') or not isinstance(transition.get('duration'),(int,float)) or not math.isfinite(transition['duration']) or transition['duration']<=0):errors.append('Invalid transition: '+scene['id'])
        for uid in scene['utteranceIds']:
            if uid not in us:errors.append('Missing scene voice: '+uid)
    voice_starts={c['utteranceId']:c['start']['offset'] for c in p['clips'] if c['kind']=='voice' and c.get('utteranceId') and c['start']['type']=='scene'}
    def resolve_ref(ref):
        if ref['type']=='scene':return ref['offset']
        uid=ref.get('utteranceId');u=us.get(uid)
        if not u or uid not in voice_starts:return None
        value=voice_starts[uid]
        if ref['type']=='utterance':return value+(u.get('duration',0) if ref.get('edge')=='end' else 0)+ref['offset']
        index=ref.get('wordIndex',-1)
        if not 0<=index<len(u.get('words',[])):return None
        return value+u['words'][index]['end' if ref.get('edge')=='end' else 'start']+ref['offset']
    for c in p['clips']:
        if c['sceneId'] not in scenes or c['trackId'] not in tracks:errors.append('Missing clip owner: '+c['id'])
        if c.get('assetId') and c['assetId'] not in assets:errors.append('Missing clip asset: '+c['id'])
        command=c.get('audioCommand')
        if command and (command.get('action') not in ('silence','duck') or not isinstance(command.get('channel'),str) or not command['channel'].strip() or not isinstance(command.get('gain',0),(int,float)) or not math.isfinite(command.get('gain',0)) or not 0<=command.get('gain',0)<=1):errors.append('Invalid audio command: '+c['id'])
        for field in ['duration','sourceIn','sourceOut','gain','fadeIn','fadeOut','cleanExposure','duckBaseTo','voiceDuck','speechResumeAfter']:
            value=c.get(field)
            if value is not None and (not isinstance(value,(int,float)) or not math.isfinite(value) or value<0 or field in ('duckBaseTo','voiceDuck') and value>1):errors.append('Invalid '+field+': '+c['id'])
        if c.get('sourceOut',c.get('sourceIn',0))<c.get('sourceIn',0):errors.append('Reversed source trim: '+c['id'])
        start=resolve_ref(c['start']);end=resolve_ref(c['end']) if c.get('end') else None
        if start is not None and (not math.isfinite(start) or start<0 or end is not None and end<start-.000001):errors.append('Invalid clip interval: '+c['id'])
        for ref in [c['start'],c.get('end')]:
            if not ref:continue
            if ref['type'] in ['utterance','word'] and ref.get('utteranceId') not in us:errors.append('Missing voice anchor: '+c['id'])
            if ref['type']=='word' and ref.get('utteranceId') in us:
                u=us[ref['utteranceId']]
                if not 0<=ref.get('wordIndex',-1)<len(u.get('words',[])):pending.append(c['id']+': unresolved word anchor')
    for cue in p.get('navigation',[]):
        scene=scenes.get(cue['sceneId']);at=resolve_ref(cue['at'])
        if not scene or at is None or not math.isfinite(at) or at<0 or cue['at'].get('utteranceId') and cue['at']['utteranceId'] not in scene['utteranceIds']:errors.append('Invalid navigation: '+cue['id'])
    for n in p['sequence']:
        if n['kind']=='scene' and n['sceneId'] not in scenes:errors.append('Missing route scene')
        if n['kind']=='stop' and not any(s['id']==n['stopId'] for s in p['stops']):errors.append('Missing route stop')
    for s in p['stops']:
        g=s['game']
        for option in g.get('options', []):
            ref = option.get('revealAt')
            if ref:
                at = resolve_ref(ref)
                if at is None or not math.isfinite(at) or at < 0 or ref.get('utteranceId') and ref['utteranceId'] not in g['introIds']:
                    errors.append('Invalid option reveal: ' + g['id'] + '.' + option['id'])
        if g.get('show') and g['show'] not in ['millionaire','pole_chudes','chgk']:errors.append('Invalid game show: '+g['id'])
        for aid in g.get('graphics',{}).values():
            if aid not in assets or assets[aid]['kind']!='image':errors.append('Missing game graphic: '+g['id'])
        if g['id']=='I-02' and (not g.get('revealAll') or g.get('maxWrong')):errors.append('Invalid Househunt rules')
        if g['id']=='I-03' and g.get('maxWrong')!=1:errors.append('Invalid CHGK rules')
    info={'schemaVersion':1,'projectId':p['id'],'projectSHA256':hashlib.sha256(markdown.encode('utf-8')).hexdigest(),'compilerVersion':'chronicles-1','status':'draft' if errors or pending else 'production_ready','utteranceCount':len(us),'clipCount':len(p['clips']),'stopCount':len(p['stops']),'errors':errors,'pendingCount':len(pending)}
    return info,pending

def main():
    sys.stdout.reconfigure(encoding='utf-8');parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--draft',action='store_true')
    parser.add_argument('--allow-silent',action='store_true',help='New Year film only: lines without a recording go as subtitles; prints their list')
    parser.add_argument('--project',type=Path,default=PROJECT)
    parser.add_argument('--manifest',type=Path,default=ROOT/'repo/src/chronicles/build-manifest.json')
    args=parser.parse_args()
    info,pending=validate(args.project,args.allow_silent)
    if args.allow_silent and pending:info['status']='silent_lines' if not info['errors'] else 'draft'
    print(json.dumps(info,ensure_ascii=False,indent=2))
    args.manifest.write_text(json.dumps(info,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    if info['errors']:raise SystemExit('Build rejected: invalid project')
    if pending and args.allow_silent:
        if info['projectId']!='chronicles-new-year-2027':raise SystemExit('Build rejected: only the New Year film plays silent lines')
        silent=list(dict.fromkeys(p.split(': ')[0] for p in pending if p.endswith(('voice','duration','alignment'))))
        print(f'\nРеплики без озвучки пойдут субтитрами ({len(silent)}):')
        for uid in silent:print('  '+uid)
        return
    if pending and not args.draft:raise SystemExit(f'Production build rejected: {len(pending)} missing/stale voice or timing dependencies. Use build:candidate for an explicit draft preview.')

if __name__=='__main__':main()
