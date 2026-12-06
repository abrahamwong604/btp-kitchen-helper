import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chefOnCall, followUp, quoteFlow, specialists } from '../lib/demo';
test('demo copy contains no prices', () => { assert.doesNotMatch(JSON.stringify({chefOnCall,followUp,quoteFlow,specialists}), /\$\s*\d/); });
