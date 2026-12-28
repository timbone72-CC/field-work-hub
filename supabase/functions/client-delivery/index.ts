// FWH TEST client delivery: the server-selected queue and event wake are
// gated by the existing exact-project flags. Legacy delivery/recovery stay OFF.
import {createDeliveryHandler} from './handler.mjs';
import {selectHostedServiceCredential} from './service-ledger.mjs';
import {isFwhTestQueueWorkerEnabled} from './queue-wakeup.mjs';
Deno.serve(createDeliveryHandler({
 // General delivery and historical recovery remain compiled OFF.
 enabled:false,
 // TEST queue remains OFF without the dedicated backend flag and exact
 // project/evidence pin. Neither GitHub cron nor SQL dispatch is set here.
 queueWorkerEnabled:isFwhTestQueueWorkerEnabled({
  flag:Deno.env.get('FWH_CLIENT_TEST_QUEUE_WORKER_ENABLED')??'',
  projectUrl:Deno.env.get('SUPABASE_URL')??'',
  evidenceClass:Deno.env.get('FWH_TEST_EVIDENCE_CLASS')??''
 }),
 // Independent event transport remains OFF until separately activated in
 // this exact disposable TEST project; SQL ticket consumption also gates it.
 eventWakeEnabled:isFwhTestQueueWorkerEnabled({
  flag:Deno.env.get('FWH_CLIENT_TEST_EVENT_WAKE_ENABLED')??'',
  projectUrl:Deno.env.get('SUPABASE_URL')??'',
  evidenceClass:Deno.env.get('FWH_TEST_EVIDENCE_CLASS')??''
 }),
 // Independent TEST-only identity/root GET gate; this cannot enable Send.
 testPreflightEnabled:Deno.env.get('FWH_CLIENT_TEST_PREFLIGHT_ENABLED')==='true',
 // Separate, explicitly enabled original-ID disposable TEST recovery only.
 // This does NOT turn on generic delivery, scheduler, Send or cleanup.
 testRecoveryEnabled:false,
 testEvidenceClass:Deno.env.get('FWH_TEST_EVIDENCE_CLASS')??'',
 testRootFolderId:Deno.env.get('FWH_CLIENT_TEST_ROOT_FOLDER_ID')??'',
 internalDriveId:Deno.env.get('FWH_INTERNAL_SHARED_DRIVE_ID')??'',
 testWorkspaceDomain:Deno.env.get('FWH_TEST_WORKSPACE_DOMAIN')??'',
 // TEST-only manual release must pin the original approved package and
 // verified company destination; an unconfigured active TEST worker fails closed.
 testReleasePackageId:Deno.env.get('FWH_CLIENT_TEST_RELEASE_PACKAGE_ID')??'',
 testReleaseDestinationId:Deno.env.get('FWH_CLIENT_TEST_RELEASE_DESTINATION_ID')??'',
 workerSecret:Deno.env.get('FWH_CLIENT_DELIVERY_WORKER_SECRET')??'',
 expectedAccount:Deno.env.get('FWH_CLIENT_DRIVE_ACCOUNT')??'',
 expectedDriveId:Deno.env.get('FWH_CLIENT_SHARED_DRIVE_ID')??'',
 clientId:Deno.env.get('FWH_GOOGLE_OAUTH_CLIENT_ID')??'',
 clientSecret:Deno.env.get('FWH_GOOGLE_OAUTH_CLIENT_SECRET')??'',
 refreshToken:Deno.env.get('FWH_GOOGLE_OAUTH_REFRESH_TOKEN')??'',
 oauthScope:Deno.env.get('FWH_GOOGLE_OAUTH_SCOPE')??'',
 supabaseUrl:Deno.env.get('SUPABASE_URL')??'',
 // Prefer Supabase's injected named secret API key, while preserving the
 // existing legacy-only environment when modern keys are not provisioned.
 serviceRoleJwt:selectHostedServiceCredential({
   legacy:Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')??'',
   modern:Deno.env.get('SUPABASE_SECRET_KEYS')??''
 }),
 // Source-only file continuation needs the separate private AES-GCM key.
 sessionVaultKey:Deno.env.get('FWH_CLIENT_DELIVERY_SESSION_VAULT_KEY')??'',
}));
