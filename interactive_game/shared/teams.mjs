import {correctKeys,key} from './verdict.mjs?v=ny51';

// Названия и цвета команд меняются только здесь.
export const TEAMS = [
  {name:'Мандарины', color:'#ff9f45'},
  {name:'Оливье', color:'#34d399'},
  {name:'Гирлянды', color:'#6cb8ff'},
  {name:'Хлопушки', color:'#ff7ac0'},
];

// Сколько команд стоит в новой игре: 2, 3, 4 или 1. Одна команда — это игра без команд, с общим счётом.
export const DEFAULT_TEAM_COUNT = 1;
export const NO_TEAMS = 1;
/** The player's team to show, or undefined in a game without teams. */
export const teamOf=(player,teamCount)=>teamCount===NO_TEAMS?undefined:TEAMS[player?.team];

// The smallest team online; equal teams are levelled by everyone ever joined.
export function smallestTeam(players,teamCount,online=null){
  const load=Array.from({length:teamCount},(_,team)=>{
    const members=players.filter(p=>p.team===team);
    return {team,online:members.filter(p=>!online||online.has(p.id)).length,all:members.length};
  });
  return load.sort((a,b)=>a.online-b.online||a.all-b.all||a.team-b.team)[0].team;
}

// Online players first, so that both the online and the full teams come out even.
export function dealTeams(players,teamCount,online=null,random=null){
  const order=[...players];
  if(random)for(let i=order.length-1;i>0;i--){
    const j=Math.floor(random()*(i+1));
    [order[i],order[j]]=[order[j],order[i]];
  }
  const here=p=>!online||online.has(p.id);
  [...order.filter(here),...order.filter(p=>!here(p))].forEach((p,i)=>{p.team=i%teamCount;});
}

// [{correct,total,points}] per team. Players who neither were online nor answered do not count.
function scoreQuestion(game,snap){
  const valid=correctKeys(game);
  const answers=(snap?.proposals||[]).filter(p=>game.kind!=='choice'||p.active);
  const answered=new Set((snap?.proposals||[]).map(p=>p.id));
  const right=new Set(answers.filter(p=>valid.includes(key(p.text))).map(p=>p.id));
  return Array.from({length:snap?.teamCount||DEFAULT_TEAM_COUNT},(_,team)=>{
    const members=(snap?.players||[]).filter(p=>p.team===team&&(p.online||answered.has(p.id)));
    const correct=members.filter(p=>right.has(p.id)).length;
    return {correct,total:members.length,points:members.length?Math.round(100*correct/members.length):0};
  });
}

// A choice counts at the first tally, a word or a free answer when the question is over.
const firstTally=new WeakMap();
export function recordTeams({round,result},snap){
  const game=round.game;
  if(game.kind==='choice'&&!firstTally.has(round))firstTally.set(round,scoreQuestion(game,snap));
  if(!result.final)return null;
  const score=firstTally.get(round)||scoreQuestion(game,snap);
  return score.some(t=>t.total)?{question:key(game.question),score}:null;
}

export function teamTotals(results,teamCount){
  return Array.from({length:teamCount},(_,team)=>
    Object.values(results||{}).reduce((sum,score)=>sum+(score[team]?.points||0),0));
}

// Every team with the top total wins; a team nobody has played for cannot.
export function winners(results,teamCount){
  const totals=teamTotals(results,teamCount);
  const played=totals.map((_,team)=>team).filter(team=>Object.values(results||{}).some(score=>score[team]?.total));
  const top=Math.max(...played.map(team=>totals[team]));
  return played.filter(team=>totals[team]===top);
}
