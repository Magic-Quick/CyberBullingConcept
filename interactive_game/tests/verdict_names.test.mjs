import test from 'node:test';
import assert from 'node:assert/strict';
import { recordDecision } from '../shared/verdict.mjs';

const options=[{id:'A'},{id:'B',correct:true}];
const proposals=[
  {id:'1',name:'Аня',text:'A',active:true,at:1000},
  {id:'2',name:'Боря',text:'A',active:true,at:2000},
  {id:'3',name:'Вера',text:'B',active:true,at:3000},
];
const decide=(raw,event)=>recordDecision({round:{game:{kind:'choice',options}},raw,result:{event,final:true}},{proposals},9000);

test('автор ответа отдельно от поддержавших: на доске он стоит крупно', () => {
  const result=decide('B','correct');
  assert.equal(result.title,'Заслуги личного состава');
  assert.deepEqual(result.entries,[{answer:'B',name:'Вера',others:[]}]);
});

test('ошибка при верной версии: сначала её автор, потом виновные со всеми поддержавшими', () => {
  const result=decide('A','wrong');
  assert.equal(result.title,'Особое мнение');
  assert.deepEqual(result.entries,[
    {answer:'Верная версия',name:'Вера · за 6 с до решения',others:[]},
    {answer:'A',name:'Аня',others:['Боря']},
  ]);
});

test('ответ без предложений записан на ведущего', () => {
  const round={game:{kind:'choice',options}};
  assert.deepEqual(recordDecision({round,raw:'A',result:{event:'wrong',final:true}},{proposals:[]}).entries,[{answer:'A',name:'Ведущий',others:[]}]);
});
