import {test} from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {makeKey} from '../src/index.js';
if(!globalThis.crypto)globalThis.crypto=webcrypto;
test('NB format and sample uniqueness',()=>{const keys=new Set();for(let i=0;i<10000;i++){const k=makeKey();assert.match(k,/^NB-[a-zA-Z0-9]{10}$/);keys.add(k);}assert.equal(keys.size,10000);});
test('longer keys',()=>{assert.match(makeKey(11),/^NB-[a-zA-Z0-9]{11}$/);assert.equal(makeKey(20).length,23);});
