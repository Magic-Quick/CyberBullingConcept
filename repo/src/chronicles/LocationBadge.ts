import type { Clip } from './model';
import { createCharacterBadge, updateCharacterBadge } from './CharacterBadge';

const locationText=(clip:Clip):Clip=>({...clip,text:clip.title??'СЕКТОР КОВЧЕГА',title:clip.text??''});

/** MovieApp's corner location HUD, using the same lettering as character cards. */
export function createLocationBadge(clip:Clip):HTMLElement {
  const badge=createCharacterBadge(locationText(clip),undefined);
  badge.classList.add('chronicles-location-badge');
  const radar=document.createElementNS('http://www.w3.org/2000/svg','svg');
  radar.classList.add('chronicles-location-radar');radar.setAttribute('viewBox','0 0 62 62');radar.setAttribute('aria-hidden','true');
  radar.innerHTML=`<rect x="1" y="1" width="60" height="60" fill="#0a1015" fill-opacity=".95" stroke="#333" stroke-opacity=".5" stroke-width="2"/>
    <g fill="none" stroke="#00f5d4"><circle cx="31" cy="31" r="7.59" opacity=".25"/><circle cx="31" cy="31" r="15.18" opacity=".35"/><circle cx="31" cy="31" r="23" stroke-width="1.5" opacity=".5"/>
    <path d="M8 31H54M31 8V54" opacity=".3"/><path d="M27 14.739H35" opacity=".4"/></g>
    <g class="chronicles-radar-sweep"><path d="M31 31L54 31L52.184 22.043Z" fill="#00f5d4" opacity=".15"/><path d="M31 31H54" stroke="#00f5d4" stroke-width="2" opacity=".9"/></g>
    <circle cx="31" cy="31" r="3.5" fill="#ffaa00"/><circle class="chronicles-radar-blip" cx="40.935" cy="41.229" r="3" fill="#00f5d4"/>`;
  badge.prepend(radar);return badge;
}

export function updateLocationBadge(badge:HTMLElement,clip:Clip,elapsed:number,playTick:boolean,tick:()=>void):void {
  updateCharacterBadge(badge,locationText(clip),elapsed,playTick,tick);
  // Derive animation from the montage clock so pause and seeking remain exact.
  const angle=elapsed*2.5;
  badge.querySelector('.chronicles-radar-sweep')?.setAttribute('transform',`rotate(${angle*180/Math.PI} 31 31)`);
  const diff=Math.abs(angle%(Math.PI*2)-.8);
  badge.querySelector('.chronicles-radar-blip')?.setAttribute('opacity',String(Math.max(.2,1-Math.min(1,diff*1.5))));
}
