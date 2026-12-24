import type { Game } from './model';
import { WordGuessRound } from '../interactive/wordGuessModel';
import { WordGuessDraft } from '../interactive/wordGuessDraft';

export type AnswerEvent = 'empty'|'invalid'|'invalid_word'|'incomplete'|'too_long'|'repeat'|'letter_correct'|'letter_misplaced'|'letter_wrong'|'word_wrong'|'correct'|'wrong'|'exhausted'|'reveal_all';
export interface AnswerResult { event: AnswerEvent; final: boolean; optionId?: string; }
export const normalizeAnswer = (s: string): string => s.normalize('NFC').toLocaleLowerCase('ru').replace(/ё/g,'е').replace(/[^a-zа-я0-9]+/gu,' ').trim();

export class GameRound {
  readonly letters?: WordGuessRound;
  readonly draft?: WordGuessDraft;
  readonly attempted = new Set<string>();
  wrong = 0;
  finished = false;
  constructor(readonly game: Game) {
    if (game.kind==='word') { this.letters=new WordGuessRound(game.answer!); this.draft=new WordGuessDraft(game.answer!.length); }
  }
  skipAsCorrect(): AnswerResult {
    this.finished=true;
    if(this.letters){this.letters.guessAutomatic(this.game.answer!);this.draft!.clear();}
    if(this.game.kind==='choice'){
      const option=this.game.options?.find(o=>o.correct)??this.game.options?.[0];
      if(option)this.attempted.add(option.id);
      return {event:this.game.revealAll?'reveal_all':'correct',final:true,optionId:option?.id};
    }
    return {event:'correct',final:true};
  }
  submit(raw: string): AnswerResult {
    if (this.finished) return {event:'repeat',final:true};
    if (!raw.trim()) return {event:'empty',final:false};
    if (this.game.kind==='choice') {
      const option=this.game.options?.find(o=>o.id.toUpperCase()===raw.trim().toUpperCase());
      if (!option) return {event:'invalid',final:false};
      if (this.game.revealAll) {this.finished=true;return {event:'reveal_all',final:true,optionId:option.id};}
      if (this.attempted.has(option.id)) return {event:'repeat',final:false,optionId:option.id};
      this.attempted.add(option.id);
      if (option.correct) {this.finished=true;return {event:'correct',final:true,optionId:option.id};}
      return {...this.fail('wrong'),optionId:option.id};
    }
    if (this.game.kind==='free') {
      const value=normalizeAnswer(raw); if (!value) return {event:'invalid',final:false};
      this.finished=true;
      const accepted=[this.game.answer!,...this.game.acceptedAnswers??[]].map(normalizeAnswer);
      return {event:accepted.includes(value)?'correct':'wrong',final:true};
    }
    const board=this.letters!, submission=this.draft!.submission(board.cells);
    const value=raw.normalize('NFC').trim().toLocaleUpperCase('ru');
    if (!/^[А-ЯЁ]+$/u.test(value)) return {event:value.length===1?'invalid':'invalid_word',final:false};
    if (value.length>board.answer.length) return {event:'too_long',final:false};
    if (value.length>1 && (submission.incomplete || value.length<board.answer.length)) return {event:'incomplete',final:false};
    const result=board.guessAutomatic(value);this.draft!.clear();
    if (result==='word_correct') {this.finished=true;return {event:'correct',final:true};}
    if (result==='word_wrong'||result==='letter_wrong') return this.fail(result);
    if (result==='repeat_letter') return {event:'repeat',final:false};
    if (result==='letter_correct') return {event:board.answer[submission.index]===value?'letter_correct':'letter_misplaced',final:false};
    return {event:result as AnswerEvent,final:false};
  }
  private fail(event: AnswerEvent): AnswerResult { this.wrong++; if(this.wrong >= (this.game.maxWrong??3)){this.finished=true;return {event:'exhausted',final:true};} return {event,final:false}; }
}

const SUFFIXES: Record<AnswerEvent,string[]> = {
  empty:['ПУСТО','ВВОД.ПУСТО'], invalid:['ВВОД.НЕКОРРЕКТНАЯ_БУКВА','НЕКОРРЕКТНО','НЕКОРРЕКТНЫЙ_ВВОД'],
  invalid_word:['ВВОД.НЕКОРРЕКТНОЕ_СЛОВО'], incomplete:['ВВОД.НЕЗАВЕРШЕНО'], too_long:['ВВОД.СЛИШКОМ_ДЛИННО'], repeat:['ПОВТОР'],
  letter_correct:['БУКВА.ВЕРНО'],letter_misplaced:['БУКВА.ДРУГОЕ_МЕСТО'],letter_wrong:['БУКВА.НЕВЕРНО'],word_wrong:['СЛОВО.НЕВЕРНО'],
  correct:['ВЕРНО','ПОБЕДА'],wrong:['НЕВЕРНО','ОШИБКА'],exhausted:['COMMON.ЛИМИТ'],reveal_all:['ПЕРВЫЙ_ВЫБОР'],
};
export const groupLines = (game: Game, optionId?: string): string[] => game.reactions['group.'+optionId] ?? [];
export function reactionCandidates(game: Game, result: AnswerResult): string[] {
  // A film without the game page has one viewer, so it has one group.
  if(game.groups)return groupLines(game,result.optionId);
  // The last wrong vote of a New Year round still gets the joke of the chosen option.
  if((result.event==='wrong'||result.event==='exhausted'&&game.id.startsWith('NY-R'))&&result.optionId&&game.reactions['wrong.'+result.optionId]?.length)return game.reactions['wrong.'+result.optionId];
  const direct=game.reactions[result.event==='reveal_all'?'first_choice':result.event];if(direct?.length)return direct;
  const all=[...new Set(Object.values(game.reactions).flat())];if(result.event==='exhausted')return ['COMMON.ЛИМИТ'];
  for(const suffix of SUFFIXES[result.event]){const prefix=`${game.id}.${suffix}`, found=all.filter(id=>id===prefix||id.startsWith(prefix+'.'));if(found.length)return found;}
  return [];
}

const lettersCount=(n:number):string=>`${n} ${n%10===1&&n%100!==11?'буква':n%10>=2&&n%10<=4&&(n%100<12||n%100>14)?'буквы':'букв'}`;
/** What the screen says about a typed answer that has no spoken reaction: otherwise the letter just disappears. */
export function answerNotice(round:GameRound,result:AnswerResult,raw:string):string {
  const word=round.letters?.answer,value=raw.normalize('NFC').trim().toLocaleUpperCase('ru');
  if(!word)return result.event==='empty'||result.event==='invalid'?'Введите ответ.':'';
  const left=` Осталось ошибок: ${(round.game.maxWrong??3)-round.wrong}.`;
  switch(result.event){
    case 'empty':return 'Введите букву или слово целиком.';
    case 'invalid':case 'invalid_word':return 'Нужны русские буквы.';
    case 'incomplete':case 'too_long':return `В слове ${lettersCount(word.length)}. Введите одну букву или слово целиком.`;
    case 'repeat':return `Буква «${value}» уже была.`;
    case 'letter_correct':case 'letter_misplaced':return `Есть буква «${value}»!`;
    case 'letter_wrong':return `Буквы «${value}» нет.`+left;
    case 'word_wrong':return 'Это не то слово.'+left;
    default:return '';
  }
}
