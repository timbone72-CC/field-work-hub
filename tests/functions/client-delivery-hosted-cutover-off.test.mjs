// FWH TEST hosted cutover: historical mutations stay OFF and retired fixed
// package routes are absent. Normal TEST queue has its existing separate gate.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createDeliveryHandler} from '../../supabase/functions/client-delivery/handler.mjs';

const source=readFileSync(new URL('../../supabase/functions/client-delivery/index.ts',import.meta.url),'utf8');
const approvedPins=[
 {packageId:'e18463b2-9afe-41b8-9700-721738839b22',destinationId:'06f157eb-230c-44b5-b3d4-a7508110bfd7',rootId:'1krqtqQ2geh59IDcyJ9-lCsZ6NnGQmVDK'},
 {packageId:'e690b8c4-708f-44c2-b6f3-4da01dc07ac4',destinationId:'06f157eb-230c-44b5-b3d4-a7508110bfd7',rootId:'1krqtqQ2geh59IDcyJ9-lCsZ6NnGQmVDK'}
];

test('hosted staging leaves legacy modes hard OFF and removes retired fixed-package options',()=>{
 for(const key of ['enabled','testRecoveryEnabled']){
  const line=source.split('\n').find(x=>new RegExp('^\\s*'+key+':').test(x));
  assert.equal(line?.trim(),key+':false,',key+' must be hard OFF');
 }
 assert.match(source,/testPreflightEnabled:Deno\.env\.get\('FWH_CLIENT_TEST_PREFLIGHT_ENABLED'\)/);
 for(const pin of approvedPins){
  for(const value of Object.values(pin)) assert.equal(source.includes(value),false,'retired hosted identity must not return');
 }
 for(const key of ['pinnedTestEnabled','twoPackageTestEnabled','twoPackageTestPins',
  'pinnedTestPackageId','pinnedTestDestinationId','pinnedTestRootFolderId']){
  assert.equal(source.includes(key),false,key+' must not be exposed');
 }
});

test('retired one-package identity is absent; verified destination/root are intentionally shared',()=>{
 assert.equal(source.includes('f42e05df-de7a-4d20-8dee-f55e09511d1f'),false,
  'retired one-package ID must not return');
 assert.equal(approvedPins[0].destinationId,approvedPins[1].destinationId);
 assert.equal(approvedPins[0].rootId,approvedPins[1].rootId);
 assert.notEqual(approvedPins[0].packageId,approvedPins[1].packageId);
 for(const name of ['FWH_CLIENT_NEW_TEST_PACKAGE_ID','FWH_CLIENT_NEW_TEST_DESTINATION_ID','FWH_CLIENT_NEW_TEST_ROOT_FOLDER_ID']){
  assert.equal(source.includes(name),false,'Environment-selected TEST identity bypass: '+name);
 }
});

test('disabled trusted handler refuses even authenticated delivery/recovery operations',async()=>{
 let providerCalls=0;
 const handler=createDeliveryHandler({
  enabled:false,testRecoveryEnabled:false,
  workerSecret:'synthetic-worker-secret-1234567890123456789012',
  fetcher:async()=>{providerCalls++;throw Error('NO_PROVIDER');}
 });
 for(const operation of ['advance_once','preallocate','continue_original_saved_first_photo_once',
  'new_test_package_step_once','new_test_package_slot_1_step_once','new_test_package_slot_2_step_once']){
  const response=await handler(new Request('https://fixture.invalid',{method:'POST',
   headers:{'content-type':'application/json',
    'x-fwh-delivery-secret':'synthetic-worker-secret-1234567890123456789012'},
   body:JSON.stringify({operation})}));
  assert.equal(response.status,503);
  assert.equal((await response.json()).status,'WORKER_NOT_ACTIVATED');
 }
 assert.equal(providerCalls,0);
});
