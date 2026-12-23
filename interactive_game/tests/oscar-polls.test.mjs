import test from 'node:test';
import assert from 'node:assert/strict';
import {recordPoll, portrait, awardText, groupComment} from '../shared/oscar-polls.mjs';

const vote=(history, n, counts)=>recordPoll(history,{
  gameId:'NY-R'+n, options:['A','B','C'].map(id=>({id,label:id})),
  members:Object.fromEntries(counts.map((count,i)=>['ABC'[i],Array(count).fill('private-name')])),
});
test('Portrait uses actual votes, ties, last take and no names',()=>{
  const data={};
  assert.equal(portrait(data).count,0);
  const tie=vote(data,18,[2,2,1]);
  assert.match(awardText('NY-R18',tie),/A и B/);
  assert.equal(portrait(data).rows[0].share,'по 40%');
  assert.ok(!JSON.stringify(data).includes('private-name'));
  vote(data,18,[0,0,3]);
  assert.equal(portrait(data).count,1);
  assert.equal(portrait(data).rows[0].choice,'C');
  assert.equal(vote(data,18,[0,0,0]),null);
  assert.equal(portrait(data).count,0);
});
test('Rare, single and unanimous votes have distinct captions',()=>{
  const data={};
  const winner=vote(data,10,[30,2,1]);
  const comments=[groupComment(winner,1),groupComment(winner,2),groupComment(vote(data,9,[4,0,0]),4)];
  assert.equal(new Set(comments).size,3);
  assert.ok(comments.every(Boolean));
  assert.equal(groupComment(winner,30),'');
  assert.match(awardText('NY-R10',winner),/драма/);
});
test('All twenty polls, seven highlights, conditional commentary',()=>{
  const data={};
  for(let n=1;n<=20;n++) vote(data,n,[3,1,1]);
  assert.equal(portrait(data).count,20);
  assert.equal(portrait(data).rows.length,7);
  assert.match(portrait(data).comment,/Утро/);
  vote(data,9,[2,2,0]);
  assert.doesNotMatch(portrait(data).comment,/Утро/);
});
