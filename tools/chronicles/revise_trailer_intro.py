"""Versioned follow-up: 13s original opening, score crossfade and impact cards."""
import copy
import hashlib
import json
from pathlib import Path
import re
import sys
import urllib.request

from retime_trailer_music import envelope, ref

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'scratch/trailer-music-20261126'
API = 'http://127.0.0.1:8878/api/chronicles/project'


def config(markdown):
    match = re.search(r'```chronicles-config\s*\n([\s\S]*?)\n```', markdown)
    return match, json.loads(match[1])


def main():
    sys.stdout.reconfigure(encoding='utf-8')
    snapshot = json.load(urllib.request.urlopen(API))
    match, p = config(snapshot['markdown'])
    if p['scenes'][0].get('opening'):
        raise SystemExit('Opening edit already present; manual changes retained.')
    (OUT / 'trailer-project-v04-before-intro.md').write_text(snapshot['markdown'], encoding='utf-8')
    _, original = config((ROOT / 'repo/src/chronicles/default-project.md').read_text(encoding='utf-8-sig'))
    original_opening = next(s['opening'] for s in original['scenes'] if s.get('opening'))
    opening = copy.deepcopy(original_opening)
    opening['activeUntil'] = 13
    # Original skull, STUDIOS/PRESENTS, series and cycle animations. The long
    # full-film disclaimer and pauses are omitted in this short trailer opening.
    opening['timeMap'] = [{'time': t, 'sourceTime': source} for t,source in [
        (0,7.8), (1,9), (3,13), (4,15), (5.4,18), (6,21),
        (6.6,24), (9.4,33.5), (10,35.5), (11.4,40.5), (13,45.5)]]
    p['scenes'][0]['opening'] = opening
    p['scenes'][0]['clockTrackId'] = 'A2'

    starts = {'TRAILER.OPEN':13.5, 'TRAILER.ARK':21,
              'TRAILER.REQUEST':45.9483, 'TRAILER.SERVER':55.7478,
              'TRAILER.FLEET':66.6496, 'TRAILER.MAMUSIN':78.8053,
              'TRAILER.KRISTIAN':87.25, 'TRAILER.RESPONSE':108.18,
              'TRAILER.END':119.1}
    for c in p['clips']:
        if c.get('utteranceId') in starts:
            duration = c['end']['offset'] - c['start']['offset']
            c['start'],c['end'] = ref(starts[c['utteranceId']]),ref(starts[c['utteranceId']]+duration)
    p['clips'] = [c for c in p['clips'] if c['kind'] != 'frame']
    ark='kovcheg_ark_ship_exterior_cistam'
    lord='ai_lord_face_closeup_canonical_1080p'
    mold='retro_film_server_mold_human_teeth_4'
    fleet='retro_film_clientarch_fleet_revisions_volley_v1'
    playrium='retro_film_playrium_trap_conveyor_v1'
    frames = [
        ('space',0,17.122,'trailer-existing-starfield',1,0),
        ('lord-intro',17.122,22.54,lord,1,0),
        ('ark',22.54,27.861,ark,1,3),
        ('ark-office',27.861,35.547,ark,1.14,0),
        ('playrium',35.547,41.4336,playrium,1,3),
        ('playrium-detail',41.4336,44.6983,playrium,1.1,0),
        ('request',44.6983,52.2778,'retro_warhammer_eduard_levin_gpt_v3',1,0),
        ('playrium-return',52.2778,55.7478,playrium,1,0),
        ('lord-server',55.7478,58.1628,lord,1,0),
        ('mold',58.1628,62.3688,mold,1,3),
        ('space-card-1',62.3688,63.1667,'trailer-existing-starfield',1,0),
        ('impact-card-1',63.1667,65.1784,'trailer-impact-black',1,0),
        ('lord-fleet',65.1784,68.1706,lord,1,0),
        ('fleet',68.1706,73.3951,fleet,1,3),
        ('space-card-2',73.3951,75.0553,'trailer-existing-starfield',1,0),
        ('impact-card-2',75.0553,77.5553,'trailer-impact-black',1,0),
        ('mamusin',77.5553,81.731,'retro_film_maksim_mamusin_android_coding_gemini_pro_v8',1,0),
        ('space-card-3',81.731,83.1823,'trailer-existing-starfield',1,0),
        ('impact-card-3',83.1823,85.1823,'trailer-impact-black',1,0),
        ('mold-return',85.1823,86,mold,1.1,0),
        ('kristian',86,90,'retro_film_kristian_repository_guardian_v2',1,0),
        ('concert-1',90,92.41,'ai_lord_concert_extreme_low_angle',1,0),
        ('concert-wide',92.41,94.65,'ai_lord_concert_arena_wide',1,0),
        ('concert-2',94.65,96.93,'ai_lord_concert_extreme_low_angle',1.04,0),
        ('song-ark',96.93,99.18,ark,1,0),
        ('concert-3',99.18,103.48,'ai_lord_concert_extreme_low_angle',1,0),
        ('concert-close',103.48,105.86,'ai_lord_concert_extreme_low_angle',1.09,0),
        ('result',105.86,108.18,'retro_film_space_cyber_cow_lasers_gemini_v1',1,2.32),
        ('response',108.18,112.93,'retro_warhammer_eduard_levin_gpt_v3',1,0),
        ('title-background',112.93,118.95,'trailer-existing-starfield',1,0),
        ('lord-end',118.95,120,lord,1,0),
    ]
    for name,start,end,asset,scale,clean in frames:
        c={'id':'trailer.frame.'+name,'sceneId':'TRAILER','trackId':'V1','kind':'frame',
           'start':ref(start),'end':ref(end),'assetId':'image:'+asset,'cleanExposure':clean}
        if scale!=1:c['transform']={'x':.5,'y':.5,'scale':scale}
        if name=='space':c['fadeIn']=.35
        p['clips'].append(c)
    identities={'request':(44.6983,52.2778),'mamusin':(77.5553,81.731),
                'kristian':(86,90),'response':(108.18,112.93)}
    for c in p['clips']:
        if c['id'].startswith('trailer.identity.'):
            start,end=identities[c['id'].split('.')[-1]]
            c['start'],c['end']=ref(start),ref(end)
    for number,start,end,text in [(1,63.1667,65.1784,'[ ПАФОСНАЯ ФРАЗА ]'),
                                  (2,75.0553,77.5553,'[ ХУК ]'),
                                  (3,83.1823,85.1823,'[ ФИНАЛЬНЫЙ ХУК ]')]:
        p['clips'].append({'id':f'trailer.placeholder.{number}','sceneId':'TRAILER','trackId':'V4',
            'kind':'screen','screenStyle':'title','label':f'Плейсхолдер {number}',
            'start':ref(start),'end':ref(end),'text':text,'fadeOut':.15,
            'transform':{'x':.5,'y':.46,'width':.9,'opacity':1}})
    black=ROOT/'media/visual/generated/Gui/trailer/impact_black_20261126.svg'
    black.write_text('<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080" viewBox="0 0 1920 1080"><path fill="#000" d="M0 0h1920v1080H0z"/></svg>\n',encoding='utf-8')
    p['assets'].append({'id':'image:trailer-impact-black','kind':'image','path':black.relative_to(ROOT).as_posix()})
    titan=copy.deepcopy(next(a for a in original['assets'] if a['id']=='audio:titan_forge'))
    p['assets'].append(titan)
    speech=[(c['start']['offset'],c['end']['offset']) for c in p['clips'] if c['kind']=='voice']
    for c in p['clips']:
        if c['id']=='trailer.music.death-star-riff':
            c['start']=ref(13);c['sourceOut']=77.15;c['fadeIn']=1.2
            c['envelope']=envelope(13,90.15,speech,.14)
    p['clips'].append({'id':'opening.music','sceneId':'TRAILER','trackId':'A2','kind':'audio',
        'assetId':titan['id'],'label':'Исходная музыка заставки · переход в Death Star Riff',
        'start':ref(0),'end':ref(14.2),'sourceIn':0,'sourceOut':14.2,'gain':1,
        'voiceDuck':1,'fadeIn':1.5,'fadeOut':1.2,'envelope':envelope(0,14.2,speech,.14)})
    updated=snapshot['markdown'][:match.start(1)]+json.dumps(p,ensure_ascii=False,indent=2)+snapshot['markdown'][match.end(1):]
    updated=updated.replace('Трейлер V04 · музыкальный монтаж','Трейлер V05 · заставка и ударные карточки',1)
    updated=updated.replace('Длительность 2:00. Death Star Riff до 1:30, затем 30 секунд существующей финальной песни.',
        'Длительность 2:00. Исходная заставка сокращена до 0:13; Death Star Riff начинается с 0:13 и переходит в существующую финальную песню на 1:30. Три временные текстовые карточки появляются на чёрном фоне строго на сильных ударах.')
    body=json.dumps({'markdown':updated,'expectedVersion':snapshot['version']}).encode()
    request=urllib.request.Request(API,data=body,method='POST',headers={'Content-Type':'application/json','Origin':'http://127.0.0.1:8878'})
    saved=json.load(urllib.request.urlopen(request));actual=json.load(urllib.request.urlopen(API))
    assert actual['markdown']==updated and actual['version']==saved['version']
    (OUT/'save-verification.json').write_text(json.dumps(saved,indent=2),encoding='utf-8')
    print(json.dumps({'saved':saved,'opening':13,'riffStart':13,'finaleStart':90,'duration':120,'cards':[63.1667,75.0553,83.1823]},ensure_ascii=False))


if __name__=='__main__':main()
