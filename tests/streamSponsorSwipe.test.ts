import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {streamSponsorSwipeDirection} from '../src/utils/sponsors.ts';
test('Only horizontal swipes turn the carousel; taps and vertical scroll preserve link and page controls',()=>{
 assert.equal(streamSponsorSwipeDirection(-75,10),1);
 assert.equal(streamSponsorSwipeDirection(90,-12),-1);
 assert.equal(streamSponsorSwipeDirection(0,0),0);
 assert.equal(streamSponsorSwipeDirection(20,5),0);
 assert.equal(streamSponsorSwipeDirection(60,100),0);
});
test('Mobile carousel does not show navigation controls or a horizontal scrollbar; desktop retains controls',async()=>{
 const source=await readFile(new URL('../src/components/public/StreamSponsorStrip.tsx',import.meta.url),'utf8');
 assert.match(source,/pages>1&&<div className="hidden items-center[^"]*lg:flex"/);
 assert.match(source,/overflow-hidden touch-pan-y no-scrollbar/);
 assert.match(source,/onTouchStart=/);
 assert.match(source,/onTouchEnd=/);
 assert.match(source,/7000/);
 assert.match(source,/onClickCapture/);
});
