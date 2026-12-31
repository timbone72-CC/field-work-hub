// Phase 6F owner console. The server, never this UI, grants authority.
// Source-only TEST environment: production parity/owner enrollment is a later gate.
const OWNER_CONSOLE_ENVIRONMENT = 'TEST';
let ownerConsoleGeneration = 0;
let ownerConsoleData = null;
let ownerConsoleBusy = false;
let ownerReviewGeneration = 0;
let ownerEnrollmentPending = null;
let ownerRosterPending = null;
let ownerInvitePending = null;
let ownerInviteBusy = false;
let ownerInviteNeedsRefresh = false;
let ownerSupervisorInvitePending = null;
let ownerSupervisorInviteBusy = false;
let ownerSupervisorInviteNeedsRefresh = false;
let ownerFreshPrompt = null;

const renderSignedInBeforeOwnerConsole = renderSignedIn;
renderSignedIn = function renderSignedInWithOwnerConsole(rows, users, organizationId) {
  const result = renderSignedInBeforeOwnerConsole(rows, users, organizationId);
  void loadOwnerConsole();
  return result;
};
signOutButton.addEventListener('click', () => {
  ownerFinishFreshPrompt(false);
  ownerConsoleGeneration++;
  ownerReviewGeneration++;
  ownerConsoleData = null;
  ownerConsoleBusy = false;
  ownerEnrollmentPending = null;
  ownerRosterPending = null;
  ownerInvitePending = null;
  ownerInviteBusy = false;
  ownerInviteNeedsRefresh = false;
  ownerSupervisorInvitePending = null;
  ownerSupervisorInviteBusy = false;
  ownerSupervisorInviteNeedsRefresh = false;
  document.getElementById('owner-office-console')?.remove();
});

function ownerIdentity() {
  return {
    epoch: adminSessionEpoch,
    generation: ownerConsoleGeneration,
    user: currentUser?.id,
    organization: currentUser?.app_metadata?.organization_id
  };
}
function ownerStillCurrent(check) {
  return Boolean(accessToken && check.epoch === adminSessionEpoch
    && check.generation === ownerConsoleGeneration
    && check.user === currentUser?.id
    && check.organization === currentUser?.app_metadata?.organization_id);
}
function ownerStatus(message, error = false) {
  const el = document.getElementById('owner-office-status');
  if (el) { el.textContent = message; el.classList.toggle('error', error); }
}
async function ownerRpc(name, params) {
  const response = await adminFetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: 'POST', headers: authHeaders(true), body: JSON.stringify(params)
  });
  if (!response.ok) {
    const error = new Error(await readableError(response, 'Owner request could not be completed.'));
    error.status = response.status;
    throw error;
  }
  return response.json();
}
// Reads verify current Owner identity; writes still require recent Auth.
async function ownerRequireRecentAuthentication(check) {
  if (!ownerStillCurrent(check)) throw Error('Your Owner session changed.');
  const readStatus = async () => {
    let status;
    try {
      status = await ownerRpc('owner_office_capacity_status', {
        p_org: check.organization, p_environment: OWNER_CONSOLE_ENVIRONMENT
      });
    } catch (error) {
      if (error?.status === 403 && ownerStillCurrent(check)) {
        ownerFinishFreshPrompt(false);
        ownerConsoleData = null;
        document.getElementById('owner-office-console')?.remove();
      }
      throw error;
    }
    if (!ownerStillCurrent(check) || status?.organization_id !== check.organization ||
        typeof status.recent_authentication !== 'boolean')
      throw Error('Current Product Owner authorization could not be verified.');
    return status.recent_authentication;
  };
  if (await readStatus()) return;
  if (!await ownerPromptFreshAuthentication(check))
    throw Error('Identity confirmation cancelled. No new change was submitted.');
  if (!await readStatus())
    throw Error('The server did not confirm recent Product Owner authentication.');
}
function ownerFinishFreshPrompt(accepted) {
  const pending = ownerFreshPrompt;
  if (!pending) return;
  ownerFreshPrompt = null;
  const password = document.getElementById('owner-reauth-password');
  if (password) password.value = '';
  const dialog = document.getElementById('owner-reauth-dialog');
  if (dialog?.open) dialog.close();
  pending.resolve(accepted);
}
function ownerPromptFreshAuthentication(check) {
  if (!ownerStillCurrent(check) || ownerFreshPrompt)
    throw Error('Finish the current identity confirmation first.');
  const dialog = document.getElementById('owner-reauth-dialog');
  const password = document.getElementById('owner-reauth-password');
  const status = document.getElementById('owner-reauth-status');
  if (!dialog || !password || !status) throw Error('Identity confirmation is unavailable. Refresh office access.');
  password.value = '';
  status.textContent = '';
  document.getElementById('owner-reauth-submit').disabled = false;
  document.getElementById('owner-reauth-cancel').disabled = false;
  return new Promise((resolve, reject) => {
    ownerFreshPrompt = {check, resolve, busy:false};
    try { dialog.showModal(); password.focus(); }
    catch (error) { ownerFreshPrompt = null; reject(error); }
  });
}
async function ownerSubmitFreshAuthentication(event) {
  event.preventDefault();
  const pending = ownerFreshPrompt;
  if (!pending || pending.busy || !ownerStillCurrent(pending.check)) return;
  const field = document.getElementById('owner-reauth-password');
  const status = document.getElementById('owner-reauth-status');
  const submit = document.getElementById('owner-reauth-submit');
  const cancel = document.getElementById('owner-reauth-cancel');
  const password = field.value;
  if (!password) return;
  field.value = '';
  pending.busy = true;
  submit.disabled = true;
  cancel.disabled = true;
  status.textContent = 'Verifying your identity…';
  try {
    await reauthenticateCurrentAdmin(password);
    if (ownerFreshPrompt === pending && ownerStillCurrent(pending.check))
      ownerFinishFreshPrompt(true);
    else if (ownerFreshPrompt === pending) ownerFinishFreshPrompt(false);
  } catch {
    if (ownerFreshPrompt === pending && ownerStillCurrent(pending.check))
      status.textContent = 'Identity could not be confirmed. Try your current password again; your work has not been changed.';
    else if (ownerFreshPrompt === pending) ownerFinishFreshPrompt(false);
  } finally {
    if (ownerFreshPrompt === pending) {
      pending.busy = false;
      submit.disabled = false;
      cancel.disabled = false;
      field.focus();
    }
  }
}
async function ownerPaged(name, organizationId) {
  const records = [];
  let cursor = null;
  for (let page = 0; page < 20; page++) {
    const batch = await ownerRpc(name, {
      p_org: organizationId, p_environment: OWNER_CONSOLE_ENVIRONMENT,
      p_after: cursor, p_limit: 50
    });
    if (!Array.isArray(batch) || batch.length > 50)
      throw Error('Unexpected owner data page; no partial results displayed.');
    records.push(...batch);
    if (batch.length < 50) return records;
    const last = batch[batch.length - 1];
    const next = name === 'owner_office_team_list' ? last.team_id : last.user_id;
    if (!next || next === cursor) throw Error('Owner data cursor did not advance.');
    cursor = next;
  }
  throw Error('Owner data exceeds the supported page window; no partial results displayed.');
}
function ownerCreateConsole() {
  let section = document.getElementById('owner-office-console');
  if (section) return section;
  section = document.createElement('details');
  section.id = 'owner-office-console';
  section.className = 'admin-action';
  // The template contains only static text; all server values use textContent.
  section.innerHTML = `
    <summary>Product Owner · Office access and seats</summary>
    <p class="muted">Owner-only controls. This does not grant customer job or photo access. Sensitive changes require recent identity confirmation.</p>
    <p id="owner-office-status" class="status" role="status" aria-live="polite"></p>
    <button id="owner-office-refresh" class="secondary" type="button">Refresh office access</button>
    <div id="owner-office-capacity" class="muted"></div>
    <dialog id="owner-reauth-dialog" aria-labelledby="owner-reauth-title">
      <form id="owner-reauth-form" class="admin-form" autocomplete="off">
        <h3 id="owner-reauth-title">Confirm your identity</h3>
        <p class="muted">You are still signed in. Confirm your password to make this protected office access change.</p>
        <label>Password <input id="owner-reauth-password" type="password" autocomplete="current-password" required></label>
        <p id="owner-reauth-status" class="status" role="status" aria-live="polite"></p>
        <div class="row gap">
          <button id="owner-reauth-cancel" type="button" class="secondary">Cancel</button>
          <button id="owner-reauth-submit" type="submit">Verify identity</button>
        </div>
      </form>
    </dialog>
    <form id="owner-office-limit-form" class="admin-form">
      <div class="form-grid">
        <label>Admin seats <input id="owner-admin-limit" type="number" min="0" step="1" required></label>
        <label>Supervisor seats <input id="owner-supervisor-limit" type="number" min="0" step="1" required></label>
      </div>
      <label>Reason for owner change
        <input id="owner-office-reason" type="text" minlength="1" maxlength="1000" required
          placeholder="Required for the access audit">
      </label>
      <button id="owner-office-limit-save" type="submit">Save office seat limits</button>
    </form>
    <h3>Supervisors</h3>
    <details id="owner-enrollment" class="admin-action">
      <summary>Enroll a verified existing Supervisor</summary>
      <p class="muted">Choose an already verified inactive Supervisor account. This reserves
        and consumes an available Supervisor seat atomically; it does not create an
        account, send an invitation, or turn on work access.</p>
      <form id="owner-enrollment-form" class="admin-form">
        <label>Verified inactive Supervisor
          <select id="owner-enrollment-user" required></select>
        </label>
        <label>Supervisor tier
          <select id="owner-enrollment-tier">
            <option value="1">Tier 1 — Work Supervisor</option>
            <option value="2">Tier 2 — Team Manager</option>
            <option value="3">Tier 3 — Organization Manager</option>
          </select>
        </label>
        <fieldset id="owner-enrollment-team-field">
          <legend>Exact supervised teams (Tier 1 or 2)</legend>
          <div id="owner-enrollment-teams"></div>
        </fieldset>
        <button type="submit">Enroll existing Supervisor</button>
        <p id="owner-enrollment-status" role="status" class="status"></p>
      </form>
    </details>
    <p class="muted">Only existing verified Supervisor grants are listed. A tier or team change
       cannot invite a new user or activate a suspended account.</p>
    <div id="owner-supervisor-list"></div>
    <div id="owner-supervisor-team-panel" class="hidden"></div>
    <h3>Invite a Supervisor</h3>
    <p class="muted">The Product Owner selects the immutable tier and team scope. The existing
      secure staff setup link lets the invitee choose their password; no temporary account is created.</p>
    <form id="owner-supervisor-invite-form" class="admin-form" autocomplete="off">
      <label>Supervisor tier
        <select id="owner-supervisor-invite-tier">
          <option value="1">Tier 1 — Work Supervisor</option>
          <option value="2">Tier 2 — Team Manager</option>
          <option value="3">Tier 3 — Organization Manager</option>
        </select>
      </label>
      <fieldset id="owner-supervisor-invite-team-field"><legend>Exact supervised teams (Tier 1 or 2)</legend>
        <div id="owner-supervisor-invite-teams"></div></fieldset>
      <label>Supervisor name <input id="owner-supervisor-invite-name" type="text" maxlength="200" required></label>
      <label>Supervisor email <input id="owner-supervisor-invite-email" type="email" maxlength="320" required autocomplete="off"></label>
      <label>Audit reason <input id="owner-supervisor-invite-reason" type="text" maxlength="1000" required></label>
      <button id="owner-supervisor-invite-submit" type="submit">Create Supervisor setup link</button>
      <p id="owner-supervisor-invite-status" class="status" role="status" aria-live="polite"></p>
    </form>
    <div id="owner-supervisor-invite-link-result" class="hidden">
      <p class="muted">Give this one-time bearer setup link only to the intended Supervisor; it is not saved to browser storage.</p>
      <label>Supervisor setup link <textarea id="owner-supervisor-invite-link" rows="4" readonly></textarea></label>
      <button id="owner-supervisor-invite-copy" class="secondary" type="button">Copy Supervisor setup link</button>
    </div>
    <h3>Invite an Admin to an existing team</h3>
    <p class="muted">Choose a current authorized team. Seats and team scope are checked by
      the server; the new Admin cannot work until the invitee completes verified setup.
      No invitation email is sent by this setup-link workflow.</p>
    <form id="owner-admin-invite-form" class="admin-form" autocomplete="off">
      <label>Existing team <select id="owner-admin-invite-team" required></select></label>
      <label>Admin name <input id="owner-admin-invite-name" type="text" maxlength="200" required></label>
      <label>Admin email <input id="owner-admin-invite-email" type="email" maxlength="320" required autocomplete="off"></label>
      <label>Audit reason <input id="owner-admin-invite-reason" type="text" maxlength="1000" required></label>
      <button id="owner-admin-invite-submit" type="submit">Create Admin setup link</button>
      <p id="owner-admin-invite-status" class="status" role="status" aria-live="polite"></p>
    </form>
    <div id="owner-admin-invite-link-result" class="hidden">
      <p class="muted">Give this one-time link only to the intended Admin. It is a bearer
        setup credential and is not saved to browser storage.</p>
      <label>Admin setup link <textarea id="owner-admin-invite-link" rows="4" readonly></textarea></label>
      <button id="owner-admin-invite-copy" class="secondary" type="button">Copy Admin setup link</button>
    </div>
    <h3>Contractor roster</h3>
    <p class="muted">Place genuinely unassigned Contractors or move an idle Contractor
      into another team, or review a roster transfer with active assignments. Existing jobs and photos stay with their original team; changing a job’s team requires a separate reviewed handoff.</p>
    <div id="owner-contractor-roster"></div>
    <details><summary>Reviewed work-order team handoff</summary>
      <p class="muted">Use the exact ID of a work order you are authorized to handle. This control does not list customer work or display photos.</p>
      <form id="owner-handoff-form" class="admin-form">
        <label>Work order (choose an already loaded job or enter its exact ID)<input id="owner-handoff-wo" list="owner-handoff-known" required></label>
        <datalist id="owner-handoff-known"></datalist>
        <label>Destination team<select id="owner-handoff-team" required></select></label>
        <label>Handoff reason<input id="owner-handoff-reason" required maxlength="1000"></label>
        <button type="submit">Review handoff</button>
      </form><div id="owner-handoff-review"></div>
    </details>
    <h3>Reviewed work access</h3>
    <p class="muted">Disabling work does not delete historical photos. Review affected teams and choose who retains responsibility before committing.</p>
    <div id="owner-office-people"></div>
    <div id="owner-access-review-panel" class="hidden"></div>`;
  const notifications = document.getElementById('notification-center');
  if (notifications) notifications.after(section);
  else document.getElementById('results-card').append(section);
  section.querySelector('#owner-reauth-form').addEventListener('submit', event => void ownerSubmitFreshAuthentication(event));
  section.querySelector('#owner-reauth-cancel').addEventListener('click', () => {
    if (!ownerFreshPrompt?.busy) ownerFinishFreshPrompt(false);
  });
  section.querySelector('#owner-reauth-dialog').addEventListener('cancel', event => {
    event.preventDefault();
    if (!ownerFreshPrompt?.busy) ownerFinishFreshPrompt(false);
  });
  section.querySelector('#owner-handoff-wo').addEventListener('focus',()=>{
    const list=section.querySelector('#owner-handoff-known');
    list.replaceChildren();
    for (const row of workOrderRows) {
      if (!row.id) continue;
      const option=document.createElement('option');option.value=row.id;option.label=row.wo_number||row.id;
      list.append(option);
    }
  });
  section.querySelector('#owner-handoff-form').addEventListener('submit',event=>{event.preventDefault();void ownerPreviewHandoff();});
  section.querySelector('#owner-office-refresh').addEventListener('click', () => void loadOwnerConsole(true));
  section.querySelector('#owner-office-limit-form').addEventListener('submit', event => {
    event.preventDefault();
    void ownerSaveLimits();
  });
  section.querySelector('#owner-enrollment-tier').addEventListener('change', () => {
    const field = document.getElementById('owner-enrollment-team-field');
    field.hidden = document.getElementById('owner-enrollment-tier').value === '3';
  });
  section.querySelector('#owner-enrollment-form').addEventListener('submit', event => {
    event.preventDefault();
    void ownerEnrollExisting();
  });
  section.querySelector('#owner-admin-invite-form').addEventListener('submit', event => {
    event.preventDefault();
    void ownerCreateAdminInvitation();
  });
  section.querySelector('#owner-supervisor-invite-form').addEventListener('submit', event => {
    event.preventDefault(); void ownerCreateSupervisorInvitation();
  });
  section.querySelector('#owner-supervisor-invite-tier').addEventListener('change', ownerSupervisorInviteUI);
  section.querySelector('#owner-supervisor-invite-copy').addEventListener('click', () => {
    const url = document.getElementById('owner-supervisor-invite-link')?.value;
    if (url) void navigator.clipboard.writeText(url).then(
      () => ownerSupervisorInviteStatus('Supervisor setup link copied.'),
      () => ownerSupervisorInviteStatus('Copy was blocked. Select and copy the link manually.', true));
  });
  section.querySelector('#owner-admin-invite-copy').addEventListener('click', () => {
    const url = document.getElementById('owner-admin-invite-link')?.value;
    if (url) {
      void navigator.clipboard.writeText(url).then(
        () => ownerInviteStatus('Admin setup link copied.'),
        () => ownerInviteStatus('Copy was blocked. Select and copy the link manually.',true)
      );
    }
  });
  return section;
}
function ownerCapacityUI(value) {
  const region = document.getElementById('owner-office-capacity');
  if (!region) return;
  region.textContent = `Admin: ${value.admin_active} active + ${value.admin_reserved} reserved / ${value.admin_limit};
    ${value.admin_available} available. Supervisor: ${value.supervisor_active} active +
    ${value.supervisor_reserved} reserved / ${value.supervisor_limit};
    ${value.supervisor_available} available.`;
  document.getElementById('owner-admin-limit').value = value.admin_limit;
  document.getElementById('owner-supervisor-limit').value = value.supervisor_limit;
}
function ownerSupervisorUI(grants) {
  const list = document.getElementById('owner-supervisor-list');
  if (!list) return;
  list.replaceChildren();
  if (!grants.length) {
    const p = document.createElement('p'); p.className = 'muted';
    p.textContent = 'No Supervisor grants yet. Choose a verified account above to enroll.';
    list.append(p); return;
  }
  for (const grant of grants) {
    const row = document.createElement('div');
    row.className = 'row gap';
    const description = document.createElement('span');
    description.textContent = `${grant.account_email || grant.user_id} · Tier ${grant.tier} ·
      ${grant.grant_active && grant.work_active ? 'active' : 'inactive'} ·
      ${grant.team_count} explicit team(s)`;
    const tier = document.createElement('select');
    tier.setAttribute('aria-label', `New Supervisor tier for ${grant.account_email || grant.user_id}`);
    for (let t = 1; t <= 3; t++) {
      const option = new Option(`Tier ${t}`, String(t), false, grant.tier === t);
      tier.add(option);
    }
    const save = document.createElement('button');
    save.type = 'button'; save.textContent = 'Change tier';
    save.addEventListener('click', () => void ownerChangeTier(grant, Number(tier.value)));
    const scope = document.createElement('button');
    scope.type = 'button'; scope.className = 'secondary';
    scope.textContent = 'Manage teams';
    scope.disabled = grant.tier === 3 || !grant.grant_active;
    scope.addEventListener('click', () => void ownerTeamPanel(grant));
    const state = document.createElement('button');
    state.type = 'button'; state.className = 'secondary';
    state.textContent = grant.grant_active ? 'Remove grant' : 'Re-enable grant';
    state.disabled = Boolean(grant.work_active);
    if (state.disabled) state.title = 'Review and disable work access first.';
    state.addEventListener('click', () => void ownerChangeGrantState(grant, !grant.grant_active));
    row.append(description, tier, save, scope, state); list.append(row);
  }
}
function ownerReason() {
  const reason = document.getElementById('owner-office-reason')?.value.trim() || '';
  if (!reason || reason.length > 1000) throw Error('Enter an audit reason (up to 1,000 characters).');
  return reason;
}
function ownerInteger(id) {
  const text = document.getElementById(id)?.value ?? '';
  const number = Number(text);
  if (!text || !Number.isSafeInteger(number) || number < 0 || number > 2147483647)
    throw Error('Office limits must be whole numbers greater than or equal to zero.');
  return number;
}
async function ownerChange(action, onSuccess) {
  if (ownerConsoleBusy || !ownerConsoleData) return;
  ownerConsoleBusy = true;
  const check = ownerIdentity(), data = ownerConsoleData;
  ownerStatus('Checking owner access and saving…');
  try {
    await ownerRequireRecentAuthentication(check);
    if (!ownerStillCurrent(check)) return;
    await action(data);
    if (!ownerStillCurrent(check)) return;
    await onSuccess?.();
    if (!ownerStillCurrent(check)) return;
    // The visible Saved status is the point where the next owner action is safe.
    // Release the guard first; otherwise an immediate Manage teams click is lost.
    ownerConsoleBusy = false;
    ownerStatus('Saved. Server permissions and revisions verified.');
  } catch (error) {
    if (!ownerStillCurrent(check)) return;
    ownerConsoleBusy = false;
    ownerStatus(error.message || 'Owner change failed. Refresh the current access data.', true);
  } finally { ownerConsoleBusy = false; }
}
async function ownerSaveLimits() {
  try {
    const reason = ownerReason();
    const admin = ownerInteger('owner-admin-limit');
    const supervisor = ownerInteger('owner-supervisor-limit');
    await ownerChange(async data => ownerRpc('owner_set_office_allowances', {
      p_org: data.organization, p_expected_revision: data.capacity.revision,
      p_admin_limit: admin, p_supervisor_limit: supervisor,
      p_reason: reason, p_environment: OWNER_CONSOLE_ENVIRONMENT
    }), async () => loadOwnerConsole(true));
  } catch (error) { ownerStatus(error.message, true); }
}
async function ownerChangeTier(grant, tier) {
  try {
    const reason = ownerReason();
    if (tier === Number(grant.tier)) throw Error('Choose a different tier first.');
    if (grant.tier === 3 && tier < 3 && !window.confirm(
      'Downgrading removes organization-wide work access. Existing photo recovery will be preserved. Continue?')) return;
    await ownerChange(data => ownerRpc('owner_change_supervisor_tier', {
      p_org: data.organization, p_user: grant.user_id,
      p_expected_revision: grant.grant_revision, p_tier: tier,
      p_reason: reason, p_environment: OWNER_CONSOLE_ENVIRONMENT
    }), async () => loadOwnerConsole(true));
  } catch (error) { ownerStatus(error.message, true); }
}
async function ownerChangeGrantState(grant, active) {
  try {
    const data = ownerConsoleData;
    const person = data?.people.find(p => p.user_id === grant.user_id);
    if (!person || person.work_role !== 'SUPERVISOR' || person.work_active
      || grant.work_active || grant.grant_active === active) {
      throw Error('Supervisor work must be disabled with reviewed continuity before changing the grant.');
    }
    const reason = ownerReason();
    if (!window.confirm(active
      ? 'Re-enable the existing Supervisor grant? Work access remains OFF until separately reviewed.'
      : 'Remove Supervisor permission? Work access must already be OFF and historical photo grants will be retained.')) return;
    const actionId = crypto.randomUUID();
    await ownerChange(current => ownerRpc('owner_set_supervisor_grant_state', {
      p_action: actionId, p_org: current.organization, p_user: grant.user_id,
      p_expected_grant_revision: grant.grant_revision,
      p_expected_access_revision: person.access_revision, p_active: active,
      p_reason: reason, p_environment: OWNER_CONSOLE_ENVIRONMENT
    }), async () => loadOwnerConsole(true));
  } catch (error) { ownerStatus(error.message, true); }
}

async function ownerTeamPanel(grant) {
  const check = ownerIdentity(), panel = document.getElementById('owner-supervisor-team-panel');
  if (!panel || !ownerConsoleData || ownerConsoleBusy) return;
  panel.classList.remove('hidden');panel.replaceChildren();
  ownerStatus('Reading exact current team grants…');
  try {
    const data = ownerConsoleData;
    const assigned = await ownerRpc('owner_supervisor_team_scope_list', {
      p_org: data.organization, p_user: grant.user_id, p_environment: OWNER_CONSOLE_ENVIRONMENT
    });
    if (!ownerStillCurrent(check)) return;
    const current = new Set(assigned.map(item => item.team_id));
    const heading = document.createElement('p');
    heading.textContent = `Team scope for ${grant.account_email || grant.user_id} (Tier ${grant.tier})`;
    panel.append(heading);
    for (const team of data.teams.filter(team => team.active || current.has(team.team_id))) {
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'secondary';
      button.textContent = `${current.has(team.team_id) ? 'Remove' : 'Add'}: ${team.team_name}`;
      button.disabled = !team.active && !current.has(team.team_id);
      button.addEventListener('click', () => void ownerUpdateTeam(grant, team, !current.has(team.team_id)));
      panel.append(button);
    }
    ownerStatus('Exact team grants loaded. Changes require the audit reason above.');
  } catch (error) {
    if (ownerStillCurrent(check)) {
      panel.replaceChildren();ownerStatus(error.message, true);
    }
  }
}
async function ownerUpdateTeam(grant, team, allowed) {
  try {
    const reason = ownerReason();
    if (!allowed && !window.confirm(
      'Remove this team from Supervisor work access? Earlier photos will remain recoverable.')) return;
    await ownerChange(data => ownerRpc('owner_set_supervisor_team_scope', {
      p_org: data.organization, p_user: grant.user_id, p_team: team.team_id,
      p_allowed: allowed, p_expected_revision: grant.grant_revision,
      p_reason: reason, p_environment: OWNER_CONSOLE_ENVIRONMENT
    }), async () => loadOwnerConsole(true));
  } catch (error) { ownerStatus(error.message, true); }
}

function ownerEnrollmentUI(people, grants, teams) {
  const select = document.getElementById('owner-enrollment-user');
  const box = document.getElementById('owner-enrollment-teams');
  const form = document.getElementById('owner-enrollment-form');
  const status = document.getElementById('owner-enrollment-status');
  if (!select || !box || !form) return;
  const granted = new Set(grants.map(grant => grant.user_id));
  if (ownerEnrollmentPending && granted.has(ownerEnrollmentPending.user)) ownerEnrollmentPending = null;
  const candidates = people.filter(person =>
    person.work_role === 'SUPERVISOR' && !person.work_active
    && person.identity_ready === true && !granted.has(person.user_id)
    && person.user_id !== currentUser?.id);
  select.replaceChildren(new Option('Select an already verified Supervisor', ''));
  for (const person of candidates) {
    select.add(new Option(person.account_email || person.user_id, person.user_id));
  }
  box.replaceChildren();
  for (const team of teams.filter(team => team.active)) {
    const label = document.createElement('label');
    const check = document.createElement('input');
    check.type = 'checkbox'; check.value = team.team_id;
    check.name = 'owner-enrollment-team';
    label.append(check, document.createTextNode(' ' + team.team_name));
    box.append(label);
  }
  const available = Number(ownerConsoleData?.capacity?.supervisor_available || 0);
  form.querySelector('button[type="submit"]').disabled =
    !candidates.length || available < 1;
  if (status) status.textContent = !candidates.length
    ? 'No eligible verified, inactive Supervisor account is available. Use Invite a Supervisor for a new account.'
    : available < 1 ? 'No Supervisor seat is available. Review office seat limits.'
    : 'Enrollment does not start work access or send a setup email.';
}
async function ownerEnrollExisting() {
  try {
    const data = ownerConsoleData;
    if (!data) throw Error('Refresh and verify Product Owner access first.');
    const user = document.getElementById('owner-enrollment-user')?.value;
    const tier = Number(document.getElementById('owner-enrollment-tier')?.value);
    const person = data.people.find(p => p.user_id === user);
    if (!person || person.identity_ready !== true || person.work_role !== 'SUPERVISOR'
      || person.work_active || data.grants.some(g => g.user_id === user)
      || person.user_id === currentUser?.id) {
      throw Error('Choose an eligible existing verified Supervisor account.');
    }
    if (![1,2,3].includes(tier)) throw Error('Choose a valid Supervisor tier.');
    const teamIds = tier === 3 ? [] :
      Array.from(document.querySelectorAll('#owner-enrollment-teams input:checked'))
        .map(input => input.value);
    const permitted = new Set(data.teams.filter(t => t.active).map(t => t.team_id));
    if ((tier < 3 && !teamIds.length) || teamIds.some(id => !permitted.has(id))
      || new Set(teamIds).size !== teamIds.length) {
      throw Error('Choose at least one exact active team for Tier 1 or Tier 2.');
    }
    if (Number(data.capacity.supervisor_available) < 1) {
      throw Error('No Supervisor seat is available.');
    }
    const reason = ownerReason();
    if (!window.confirm('Enroll this existing verified account with the selected tier and teams? ' +
      'A Supervisor seat will be reserved and consumed in one server action. Work access stays OFF.')) return;
    const fingerprint = JSON.stringify({
      organization: data.organization, user, tier,
      teams: [...teamIds].sort(), reason, revision: person.access_revision
    });
    if (ownerEnrollmentPending && ownerEnrollmentPending.fingerprint !== fingerprint) {
      throw Error('An earlier enrollment outcome may be uncertain. Refresh and reconcile it before changing the request.');
    }
    const actionId = ownerEnrollmentPending?.actionId || crypto.randomUUID();
    await ownerChange(async current => {
      ownerEnrollmentPending = { actionId, fingerprint, user };
      try {
        return await ownerRpc('owner_enroll_supervisor_with_seat', {
          p_action: actionId, p_org: current.organization, p_user: user,
          p_expected_access_revision: person.access_revision,
          p_tier: tier, p_team_ids: teamIds, p_reason: reason,
          p_environment: OWNER_CONSOLE_ENVIRONMENT
        });
      } catch(error) {
        if (error.status >= 400 && error.status < 500
          && ![408,429].includes(error.status)) ownerEnrollmentPending=null;
        throw error;
      }
    }, async () => {
      await loadOwnerConsole(true);
      if (!ownerConsoleData?.grants.some(grant => grant.user_id === user))
        throw Error('Enrollment response needs reconciliation. Refresh and retry the SAME request.');
      ownerEnrollmentPending = null;
    });
  } catch (error) {
    ownerStatus(error.message || 'Enrollment failed. Review the current account status.', true);
  }
}

function ownerRosterUI(people, teams) {
  const root = document.getElementById('owner-contractor-roster');
  if (!root) return;
  root.replaceChildren();
  const activeTeams = teams.filter(team => team.active);
  const contractors = people.filter(person => person.work_role === 'CONTRACTOR');
  if (ownerRosterPending) {
    const target = contractors.find(person => person.user_id === ownerRosterPending.user);
    if (target && target.roster_team_id === ownerRosterPending.destination) ownerRosterPending = null;
  }
  if (!contractors.length) {
    const p = document.createElement('p');
    p.className = 'muted';p.textContent = 'No Contractor identities available.';
    root.append(p);
  }
  for (const person of contractors) {
    const row = document.createElement('div');row.className = 'row gap';
    const currentTeam = teams.find(t => t.team_id === person.roster_team_id);
    const label = document.createElement('span');
    label.textContent = `${person.account_email || person.user_id} ·
      ${currentTeam?.team_name || 'Unassigned'} ·
      ${person.work_active ? 'work enabled' : 'work disabled'}`;
    const select = document.createElement('select');
    select.setAttribute('aria-label', `Roster destination for ${person.account_email || person.user_id}`);
    select.add(new Option('Choose destination team', ''));
    for (const team of activeTeams) {
      if (team.team_id !== person.roster_team_id)
        select.add(new Option(team.team_name, team.team_id));
    }
    const action = document.createElement('button');
    action.className = 'secondary';action.type = 'button';
    action.textContent = person.roster_team_id ? 'Review idle transfer' : 'Place unassigned';
    action.disabled = !person.work_active || person.identity_ready !== true
      || !activeTeams.length;
    action.addEventListener('click', () => void ownerMoveRoster(person, select.value));
    row.append(label, select, action);
    if (person.roster_team_id) {
      const reviewed=document.createElement('button');reviewed.type='button';reviewed.className='secondary';
      reviewed.textContent='Review transfer with open jobs';reviewed.disabled=action.disabled;
      reviewed.addEventListener('click',()=>void ownerMoveRoster(person,select.value,true));
      row.append(reviewed);
    }
    root.append(row);
  }
}
async function ownerMoveRoster(person, destination, reviewed=false) {
  try {
    const data = ownerConsoleData;
    if (!data || !person.work_active || person.identity_ready !== true
      || person.work_role !== 'CONTRACTOR'
      || !data.teams.some(t => t.team_id === destination && t.active)
      || destination === person.roster_team_id) {
      throw Error('Choose a different active team for a verified Contractor.');
    }
    const reason = ownerReason();
    const fingerprint = JSON.stringify({org:data.organization, user:person.user_id,
      destination, revision:person.roster_revision || null, reason, reviewed});
    if (ownerRosterPending && ownerRosterPending.fingerprint !== fingerprint)
      throw Error('A previous roster operation may be uncertain. Reconcile that operation before changing details.');
    if (!reviewed && !window.confirm(person.roster_team_id
      ? 'Move this idle Contractor roster entry? Existing job and photo ownership will NOT move; an active assignment blocks this operation.'
      : 'Place this unassigned Contractor with the selected team? A verified Contractor seat is required.')) return;
    const actionId = ownerRosterPending?.actionId || crypto.randomUUID();
    await ownerChange(async current => {
      const check=ownerIdentity();
      const request={p_org:current.organization,p_user:person.user_id,p_team:destination,
        p_expected_revision:person.roster_revision||null,p_reason:reason,p_environment:OWNER_CONSOLE_ENVIRONMENT};
      const review=ownerRosterPending?.review || (reviewed ? await reviewRosterTransfer(request,()=>ownerStillCurrent(check)) : null);
      if (reviewed&&!review) throw Error('Roster transfer not confirmed.');
      ownerRosterPending = {actionId,fingerprint,user:person.user_id,destination,review};
      try {
        return await ownerRpc(reviewed?'manage_reviewed_contractor_roster':'manage_idle_contractor_roster',{
          ...request,p_action:actionId,...(review?{p_review_fingerprint:review}:{})
        });
      } catch(error) {
        // A transaction-level 4xx is a confirmed rejection. Only uncertain
        // network/5xx outcomes retain the immutable action for exact retry.
        if (error.status >= 400 && error.status < 500
          && ![408,429].includes(error.status)) ownerRosterPending=null;
        throw error;
      }
    },async () => {
      await loadOwnerConsole(true);
      const current = ownerConsoleData?.people.find(p=>p.user_id === person.user_id);
      if (!current || current.roster_team_id !== destination)
        throw Error('Roster change outcome needs reconciliation. Refresh and retry the same request.');
      ownerRosterPending=null;
    });
  } catch (error) {ownerStatus(error.message || 'Roster change failed.',true);}
}

async function ownerPreviewHandoff() {
  const data=ownerConsoleData,check=ownerIdentity(),panel=document.getElementById('owner-handoff-review');
  if (!data||ownerConsoleBusy||!panel) return;
  panel.replaceChildren();
  const wo=document.getElementById('owner-handoff-wo').value.trim();
  const destination=document.getElementById('owner-handoff-team').value;
  const reason=document.getElementById('owner-handoff-reason').value.trim();
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(wo)
    ||!data.teams.some(t=>t.active&&t.team_id===destination)||!reason) {
    ownerStatus('Enter the exact work order ID, destination and reason.',true);return;
  }
  try {
    await ownerRequireRecentAuthentication(check);
    if(!ownerStillCurrent(check))return;
    const review=await ownerRpc('preview_work_order_team_handoff',{p_work_order:wo,p_destination:destination,p_environment:OWNER_CONSOLE_ENVIRONMENT});
    if(!ownerStillCurrent(check))return;
    if(review.organization_id!==data.organization||review.work_order_id!==wo||review.new_team_id!==destination)
      throw Error('Handoff review did not match the verified organization and work order.');
    const consent=!review.eligible&&review.consent_possible&&review.consent_status==='NOT_REQUESTED';
    if(!review.eligible&&!consent) throw Error(review.block_reason||`Handoff not yet eligible: ${review.consent_status||'blocked'}`);
    if(!/^[0-9a-f]{32}$/.test(review.review_fingerprint||''))throw Error('Invalid reviewed handoff fingerprint.');
    const text=document.createElement('p');
    text.textContent=consent?'Request consent from the original Contractor; no work or photos move.'
      :`Move responsibility from ${review.old_team_name} to ${review.new_team_name} (${review.handoff_kind||'undispatched'}). Original assignment and photos remain protected. ${review.protected_photo_count||0} protected photos; ${review.recovery_recipient_count||0} recovery recipients.`;
    const button=document.createElement('button');button.type='button';
    button.textContent=consent?'Request Contractor consent':'Confirm reviewed handoff';
    const action=crypto.randomUUID();
    button.addEventListener('click',()=>void ownerChange(async()=>{
      if(!ownerStillCurrent(check)||!panel.isConnected||wo!==document.getElementById('owner-handoff-wo').value.trim()
       ||destination!==document.getElementById('owner-handoff-team').value||reason!==document.getElementById('owner-handoff-reason').value.trim())
       throw Error('Handoff inputs changed; review again.');
      const result=await ownerRpc(consent?'request_work_order_team_handoff_consent':'handoff_work_order_team',{
        [consent?'p_request':'p_action']:action,p_work_order:wo,p_destination:destination,
        p_reason:reason,p_environment:OWNER_CONSOLE_ENVIRONMENT,p_expected_fingerprint:review.review_fingerprint
      });
      if(result.work_order_id!==wo||(consent?result.request_id!==action||result.status!=='PENDING':result.action_id!==action||result.status!=='HANDED_OFF'||result.new_team_id!==destination))
        throw Error('Handoff outcome unresolved; retry the exact action.');
    },async()=>{panel.replaceChildren();await loadOwnerConsole(true);}));
    panel.append(text,button);ownerStatus('Review the exact handoff before confirming.');
  } catch(error) {if(ownerStillCurrent(check))ownerStatus(error.message,true);}
}

function ownerPeopleUI(people) {
  const root = document.getElementById('owner-office-people');
  if (!root) return;
  root.replaceChildren();
  for (const person of people) {
    const row = document.createElement('div');
    row.className = 'row gap';
    const label = document.createElement('span');
    label.textContent = `${person.account_email || person.user_id} · ${person.work_role} ·
      ${person.work_active ? 'work enabled' : 'work disabled'}`;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = person.work_active ? 'secondary' : '';
    button.textContent = person.work_active ? 'Review disable' : 'Review restore';
    // An owner signed in via the existing Admin workspace must not lock that
    // very session out before the separate owner-only login is implemented.
    if (person.user_id === currentUser?.id && person.work_active) {
      button.disabled = true;
      button.title = 'Use a separate verified owner session to change this account.';
    }
    if (!person.work_active && person.work_role === 'SUPERVISOR'
      && ownerConsoleData?.grants.some(g => g.user_id === person.user_id && !g.grant_active)) {
      button.disabled = true;
      button.title = 'Re-enable the Supervisor grant before reviewing work restoration.';
    }
    button.addEventListener('click', () => void ownerReviewAccess(person, !person.work_active));
    row.append(label, button);
    root.append(row);
  }
}
async function ownerReadAccessReview(person, requestedActive, organization) {
  const teams = [];
  let cursor = null;
  let fingerprint = null;
  let first = null;
  for (let page = 0; page < 20; page++) {
    const result = await ownerRpc('review_account_work_access', {
      p_target: person.user_id,
      p_active: requestedActive,
      p_environment: OWNER_CONSOLE_ENVIRONMENT,
      p_limit: 50,
      p_after_team: cursor,
      p_expected_fingerprint: fingerprint
    });
    if (!result || result.organization_id !== organization
        || result.target_user_id !== person.user_id
        || result.requested_active !== requestedActive
        || !/^[a-f0-9]{64}$/.test(result.review_fingerprint)
        || !Array.isArray(result.teams) || result.teams.length > 50
        || (fingerprint && fingerprint !== result.review_fingerprint)) {
      throw Error('Account review changed or included unexpected scope; reload.');
    }
    if (!first) {
      first = result;
      fingerprint = result.review_fingerprint;
    }
    teams.push(...result.teams);
    cursor = result.next_team;
    if (!cursor) {
      if (teams.length !== Number(result.total_teams))
        throw Error('Incomplete account-team review; no change authorized.');
      return { ...first, teams };
    }
  }
  throw Error('Too many teams to review safely in this page.');
}
function renderAccountAccessFacts(region,person,requestedActive,review,people,allowScopedManagerId=false) {
    const heading = document.createElement('p');
    heading.textContent = `${requestedActive ? 'Restore' : 'Disable'} work for
      ${person.account_email || person.user_id}: ${review.affected_jobs} current jobs,
      ${review.in_progress_jobs} in progress, ${review.field_complete_jobs} field-complete.`;
    region.append(heading);
    const decisions = [];
    if (review.continuity_required) {
      for (const team of review.teams) {
        const label = document.createElement('label');
        label.textContent = `${team.name} · ${team.affected_jobs} affected jobs · `;
        const available = Array.isArray(team.manager_user_ids) ? team.manager_user_ids : [];
        if (Number(team.manager_count) > 0 && !available.length)
          throw Error('A team manager exists but cannot be selected; stop and reload.');
        if (available.length) {
          const select = document.createElement('select');
          select.add(new Option('Choose the responsible manager', ''));
          for (const userId of available) {
            const manager = people.find(p => p.user_id === userId);
            if (!manager && !allowScopedManagerId) throw Error('Manager identity not verified in current organization.');
            select.add(new Option(manager?.account_email || userId, userId));
          }
          label.append(select);
          decisions.push(() => {
            if (!select.value) throw Error(`Choose a responsible manager for ${team.name}.`);
            return { team_id: team.team_id, decision: 'KEEP_MANAGER',
              manager_user_id: select.value };
          });
        } else {
          const ack = document.createElement('input');
          ack.type = 'checkbox';
          label.append('No eligible manager. Explicitly mark this team as needing one.', ack);
          decisions.push(() => {
            if (!ack.checked) throw Error(`Acknowledge the missing manager for ${team.name}.`);
            return { team_id: team.team_id, decision: 'NEEDS_MANAGER' };
          });
        }
        region.append(label);
      }
    }
    return decisions;
}

function mountManagedAccess(root) {
  if (!root || root.children.length) return;
  root.innerHTML='<details><summary>Reviewed work access</summary><button class="secondary" type="button">Load manageable accounts</button><p role="status"></p><div></div><section></section></details>';
  const [load,status,list,panel]=[root.querySelector('button'),root.querySelector('p'),root.querySelector('div'),root.querySelector('section')];
  const check=ownerIdentity();
  const current=()=>root.isConnected && !root.classList.contains('hidden') && ownerStillCurrent(check);
  let generation=0, pending=null, busy=false;
  const message=(value,error=false)=>{status.textContent=value;status.classList.toggle('error',error);};
  async function refresh() {
    if (!current() || busy) return;
    const version=++generation; list.replaceChildren(); panel.replaceChildren();
    try {
      const people=await ownerPaged('office_manageable_people_list',check.organization);
      if (!current()||version!==generation) return;
      for (const person of people) {
        const row=document.createElement('div'); row.className='row gap';
        const name=document.createElement('span');
        name.textContent=`${person.account_email||person.user_id} · ${person.work_role} · ${person.work_active?'work enabled':'work disabled'}`;
        const action=document.createElement('button'); action.type='button';action.className='secondary';
        action.textContent=person.work_active?'Review disable':'Review restore';
        action.disabled=!person.work_active && (!person.can_restore || !person.identity_ready);
        action.addEventListener('click',async()=>{
          if (!current()||busy) return;
          const version=++generation, requested=!person.work_active;
          panel.replaceChildren();
          try {
            const review=await ownerReadAccessReview(person,requested,check.organization);
            if (!current()||version!==generation) return;
            const decisions=renderAccountAccessFacts(panel,person,requested,review,people,true);
            const reason=document.createElement('input');reason.placeholder='Reason for work-access change';
            reason.maxLength=1000;reason.setAttribute('aria-label','Reason for work-access change');
            const save=document.createElement('button');save.type='button';
            save.textContent=requested?'Confirm reviewed restore':'Confirm reviewed disable';
            panel.append(reason,save);
            save.addEventListener('click',async()=>{
              if (!current()||busy||version!==generation) return;
              try {
                const why=reason.value.trim(); if (!why) throw Error('Enter a reason.');
                const request={p_target:person.user_id,p_expected_revision:review.access_revision,
                  p_active:requested,p_reason:why,p_environment:OWNER_CONSOLE_ENVIRONMENT,
                  p_review_fingerprint:review.review_fingerprint,p_continuity:decisions.map(d=>d())};
                if (pending && JSON.stringify(pending.request)!==JSON.stringify(request))
                  throw Error('Previous action unresolved; retry its exact review.');
                if (!window.confirm(requested?'Restore current work access?':'Disable work access? Historical photo recovery remains separate.')) return;
                pending ||= {request,action:crypto.randomUUID()};
                busy=true;save.disabled=true;load.disabled=true;
                await ownerRpc('set_reviewed_account_work_access',{...request,p_action:pending.action});
                if (!current()) return;
                pending=null;busy=false;await refresh();message('Server confirmed reviewed work-access change.');
              } catch(error) {
                if (error.status>=400&&error.status<500&&![408,429].includes(error.status)) pending=null;
                if(current()) message(error.message,true);
              } finally {busy=false;save.disabled=false;load.disabled=false;}
            });
            message('Review the affected work and confirm only the intended account.');
          } catch(error) {if(current()&&version===generation) message(error.message,true);}
        });
        row.append(name,action);list.append(row);
      }
      message(people.length?'Current manageable accounts loaded.':'No manageable accounts in your current scope.');
    } catch(error) {if(current()&&version===generation) message(error.message,true);}
  }
  load.addEventListener('click',()=>void refresh());
}

async function reviewRosterTransfer(request,stillCurrent) {
  const {p_org,p_user,p_team,p_expected_revision,p_environment}=request;
  const review=await ownerRpc('review_contractor_roster_transfer',{p_org,p_user,p_team,p_expected_revision,p_environment});
  if (!stillCurrent()) return null;
  if(review.organization_id!==p_org||review.user_id!==p_user||review.new_team_id!==p_team
     ||!review.old_team_id||!/^[0-9a-f]{64}$/.test(review.review_fingerprint)
     ||!Number.isSafeInteger(review.active_assignments)||!Number.isSafeInteger(review.protected_photo_count))
    throw Error('Roster review did not match the requested transfer.');
  return window.confirm(`Transfer roster from ${review.old_team_name} to ${review.new_team_name}? ${review.active_assignments} active assignments and ${review.protected_photo_count} protected photos remain with their original work. This does not hand off a job.`)
    ? review.review_fingerprint : null;
}

async function ownerReviewAccess(person, requestedActive) {
  if (!ownerConsoleData || ownerConsoleBusy) return;
  const check = ownerIdentity();
  const reviewGeneration = ++ownerReviewGeneration;
  const region = document.getElementById('owner-access-review-panel');
  if (!region) return;
  region.classList.remove('hidden'); region.replaceChildren();
  ownerStatus('Reviewing current account, teams, and affected work…');
  try {
    const data = ownerConsoleData;
    await ownerRequireRecentAuthentication(check);
    if (!ownerStillCurrent(check) || reviewGeneration !== ownerReviewGeneration) return;
    const review = await ownerReadAccessReview(person, requestedActive, data.organization);
    if (!ownerStillCurrent(check) || reviewGeneration !== ownerReviewGeneration) return;
    const decisions = renderAccountAccessFacts(region,person,requestedActive,review,data.people);
    const confirm = document.createElement('button');
    confirm.type = 'button';
    confirm.textContent = requestedActive ? 'Confirm reviewed restore' : 'Confirm reviewed disable';
    confirm.addEventListener('click', () => {
      try {
        const continuity = decisions.map(getDecision => getDecision());
        const reason = ownerReason();
        if (!window.confirm(requestedActive
          ? 'Restore this account’s current work permissions? Historical recovery remains separate.'
          : 'Disable new work access? Existing protected photos remain recoverable; active jobs and offline work must still be handled.')) return;
        void ownerChange(data => ownerRpc('set_reviewed_account_work_access', {
          p_action: crypto.randomUUID(),
          p_target: person.user_id,
          p_expected_revision: review.access_revision,
          p_active: requestedActive, p_reason: reason,
          p_environment: OWNER_CONSOLE_ENVIRONMENT,
          p_review_fingerprint: review.review_fingerprint,
          p_continuity: continuity
        }), async () => loadOwnerConsole(true));
      } catch (error) { ownerStatus(error.message, true); }
    });
    region.append(confirm);
    ownerStatus('Review the listed team continuity before confirming. Nothing has been changed.');
  } catch (error) {
    if (ownerStillCurrent(check) && reviewGeneration === ownerReviewGeneration) {
      region.replaceChildren();
      ownerStatus(error.message || 'Unable to review this account.', true);
    }
  }
}

function ownerInviteStatus(message, error = false) {
  const el = document.getElementById('owner-admin-invite-status');
  if (el) { el.textContent = message; el.classList.toggle('error', error); }
}

function ownerInviteUI(capacity, teams) {
  ownerInviteNeedsRefresh = false;
  const select = document.getElementById('owner-admin-invite-team');
  const button = document.getElementById('owner-admin-invite-submit');
  if (!select || !button) return;
  const previous = select.value;
  select.replaceChildren(new Option('Choose an active team', ''));
  for (const team of teams.filter(t => t.active)) {
    select.add(new Option(team.team_name, team.team_id));
  }
  select.value = [...select.options].some(o => o.value === previous) ? previous : '';
  button.disabled = ownerInviteBusy || ownerInviteNeedsRefresh || Number(capacity.admin_available) < 1;
  if (Number(capacity.admin_available) < 1 && !ownerInvitePending) {
    ownerInviteStatus('No Admin seat is available; only the Product Owner can raise the allowance.');
  }
}

function ownerSupervisorInviteStatus(message, error = false) {
  const el = document.getElementById('owner-supervisor-invite-status');
  if (el) { el.textContent = message; el.classList.toggle('error', error); }
}
function ownerSupervisorInviteUI() {
  const data = ownerConsoleData, field = document.getElementById('owner-supervisor-invite-team-field');
  const box = document.getElementById('owner-supervisor-invite-teams');
  const tier = Number(document.getElementById('owner-supervisor-invite-tier')?.value);
  const button = document.getElementById('owner-supervisor-invite-submit');
  if (!data || !field || !box || !button) return;
  field.hidden = tier === 3;
  const selected = new Set(Array.from(box.querySelectorAll('input:checked')).map(input => input.value));
  box.replaceChildren();
  for (const team of data.teams.filter(item => item.active)) {
    const label = document.createElement('label');
    const input = document.createElement('input'); input.type = 'checkbox'; input.value = team.team_id;
    input.checked = selected.has(team.team_id); label.append(input, document.createTextNode(' ' + team.team_name));
    box.append(label);
  }
  button.disabled = ownerSupervisorInviteBusy || ownerSupervisorInviteNeedsRefresh
    || (Number(data.capacity.supervisor_available) < 1 && !ownerSupervisorInvitePending);
  if (Number(data.capacity.supervisor_available) < 1 && !ownerSupervisorInvitePending)
    ownerSupervisorInviteStatus('No Supervisor seat is available; only the Product Owner can raise the allowance.');
}
async function ownerCreateSupervisorInvitation() {
  const check = ownerIdentity(), data = ownerConsoleData;
  const tier = Number(document.getElementById('owner-supervisor-invite-tier')?.value);
  const teamIds = tier === 3 ? [] : Array.from(document.querySelectorAll('#owner-supervisor-invite-teams input:checked')).map(input => input.value).sort();
  const displayName = document.getElementById('owner-supervisor-invite-name')?.value.trim() || '';
  const email = document.getElementById('owner-supervisor-invite-email')?.value.trim().toLowerCase() || '';
  const reason = document.getElementById('owner-supervisor-invite-reason')?.value.trim() || '';
  const quota = data?.capacity;
  const activeTeams = new Set(data?.teams.filter(team => team.active).map(team => team.team_id));
  if (ownerSupervisorInviteBusy || !ownerStillCurrent(check) || !data || data.organization !== check.organization
    || (Number(quota?.supervisor_available) < 1 && !ownerSupervisorInvitePending) || ![1,2,3].includes(tier)
    || (tier < 3 && (!teamIds.length || teamIds.some(id => !activeTeams.has(id))))
    || (tier === 3 && teamIds.length) || !displayName || !email || !reason) {
    ownerSupervisorInviteStatus('Refresh office seats and choose a valid tier and active team scope.', true); return;
  }
  const request = { tier, team_ids: teamIds, display_name: displayName, email, reason,
    expected_allowance_revision: ownerSupervisorInvitePending?.request.expected_allowance_revision ?? quota.revision };
  if (ownerSupervisorInvitePending && JSON.stringify(ownerSupervisorInvitePending.request) !== JSON.stringify(request)) {
    ownerSupervisorInviteStatus('An earlier Supervisor invitation needs reconciliation first.', true); return;
  }
  ownerSupervisorInviteBusy = true;
  document.getElementById('owner-supervisor-invite-submit').disabled = true;
  document.getElementById('owner-supervisor-invite-link-result')?.classList.add('hidden');
  ownerSupervisorInviteStatus('Verifying the exact Supervisor seat and invitation…');
  try {
    await ownerRequireRecentAuthentication(check);
    if (!ownerStillCurrent(check)) return;
    ownerSupervisorInvitePending ||= { action: crypto.randomUUID(), request };
    const action = ownerSupervisorInvitePending.action;
    const response = await adminFetch(`${SUPABASE_URL}/functions/v1/admin-invite-contractor`, {
      method: 'POST', headers: authHeaders(true),
      body: JSON.stringify({ operation: 'invite_supervisor', action_id: action, ...request })
    });
    const result = await response.json().catch(() => ({}));
    if (!ownerStillCurrent(check)) return;
    if (response.status === 409 && result.code === 'SUPERVISOR_IDENTITY_EXISTS' &&
        ownerSupervisorInvitePending?.action === action) {
      ownerSupervisorInvitePending = null;
      throw new Error(result.error || 'This email already belongs to an account or pending invitation.');
    }
    if (!response.ok || result.status !== 'BOUND' || !result.setup_url || result.action_id !== action
      || result.role !== 'SUPERVISOR') throw new Error(result.error || 'The original Supervisor invitation requires reconciliation.');
    document.getElementById('owner-supervisor-invite-link').value = result.setup_url;
    document.getElementById('owner-supervisor-invite-link-result').classList.remove('hidden');
    ownerSupervisorInvitePending = null; ownerSupervisorInviteNeedsRefresh = true;
    ownerSupervisorInviteStatus('Supervisor setup link ready. Refresh office access before another invitation.');
    for (const id of ['owner-supervisor-invite-name','owner-supervisor-invite-email','owner-supervisor-invite-reason']) document.getElementById(id).value = '';
  } catch (error) {
    if (ownerStillCurrent(check)) ownerSupervisorInviteStatus(
      `${error instanceof Error ? error.message : 'Invitation status is uncertain.'}${ownerSupervisorInvitePending ? ' The exact action remains protected; retry only this request.' : ''}`, true);
  } finally {
    ownerSupervisorInviteBusy = false;
    if (ownerStillCurrent(check)) ownerSupervisorInviteUI();
  }
}

async function ownerCreateAdminInvitation() {
  const check = ownerIdentity();
  const teamId = document.getElementById('owner-admin-invite-team')?.value || '';
  const displayName = document.getElementById('owner-admin-invite-name')?.value.trim() || '';
  const email = document.getElementById('owner-admin-invite-email')?.value.trim().toLowerCase() || '';
  const reason = document.getElementById('owner-admin-invite-reason')?.value.trim() || '';
  const quota = ownerConsoleData?.capacity;
  if (ownerInviteBusy || !ownerStillCurrent(check) || !quota ||
    ownerConsoleData?.organization !== check.organization ||
    Number(quota.admin_available) < 1 ||
    !ownerConsoleData.teams.some(team => team.team_id === teamId && team.active) ||
    !email || !displayName || !reason) {
    ownerInviteStatus('Refresh office seats and select an available, authorized team.', true);
    return;
  }
  // The action UUID is never regenerated for a retry after an ambiguous
  // network/side-effect outcome. Editing inputs requires a separate reviewed
  // operation, not silent replacement of a reserved seat.
  const request = { team_id: teamId, display_name: displayName, email, reason,
    expected_allowance_revision: quota.revision };
  if (ownerInvitePending &&
    JSON.stringify(ownerInvitePending.request) !== JSON.stringify(request)) {
    ownerInviteStatus('An earlier invitation needs review first. Do not start another request.', true);
    return;
  }
  ownerInviteBusy = true;
  document.getElementById('owner-admin-invite-submit').disabled = true;
  document.getElementById('owner-admin-invite-link-result')?.classList.add('hidden');
  ownerInviteStatus('Verifying the exact Admin seat and invitation…');
  try {
    await ownerRequireRecentAuthentication(check);
    if (!ownerStillCurrent(check)) return;
    ownerInvitePending ||= { action: crypto.randomUUID(), request };
    const action = ownerInvitePending.action;
    const response = await adminFetch(`${SUPABASE_URL}/functions/v1/admin-invite-contractor`, {
      method: 'POST', headers: authHeaders(true),
      body: JSON.stringify({ operation: 'invite_admin', action_id: action, ...request })
    });
    const result = await response.json().catch(() => ({}));
    if (!ownerStillCurrent(check)) return;
    if (!response.ok || result.status !== 'BOUND' || !result.setup_url ||
      result.action_id !== action) {
      throw new Error(result.error || 'The original invitation requires reconciliation.');
    }
    // Only the original completed request can display its returned bearer link.
    const link = document.getElementById('owner-admin-invite-link');
    if (link) link.value = result.setup_url;
    document.getElementById('owner-admin-invite-link-result')?.classList.remove('hidden');
    ownerInvitePending = null;
    ownerInviteNeedsRefresh = true;
    ownerInviteStatus('Setup link ready. Refresh office access before requesting another seat.');
    document.getElementById('owner-admin-invite-name').value = '';
    document.getElementById('owner-admin-invite-email').value = '';
    document.getElementById('owner-admin-invite-reason').value = '';
    // Avoid racing unrelated office controls with an implicit console reload.
    // The server still checks every capacity revision and current team grant.
  } catch (error) {
    if (ownerStillCurrent(check)) {
      ownerInviteStatus(
        (error instanceof Error ? error.message : 'Invitation status is uncertain.') +
        (ownerInvitePending ? ' The original action is protected; retry only this exact request.' : ''), true);
    }
  } finally {
    ownerInviteBusy = false;
    if (ownerStillCurrent(check)) {
      const button = document.getElementById('owner-admin-invite-submit');
      if (button) button.disabled = ownerInviteNeedsRefresh;
    }
  }
}

async function loadOwnerConsole(force = false) {
  const check = ownerIdentity();
  if (!check.user || !check.organization) return;
  if (force) {
    ownerReviewGeneration++;
    document.getElementById('owner-supervisor-team-panel')?.classList.add('hidden');
  }
  try {
    // Every response is server-checked; metadata alone never makes someone owner.
    const capacity = await ownerRpc('owner_office_capacity_status', {
      p_org: check.organization, p_environment: OWNER_CONSOLE_ENVIRONMENT
    });
    if (!ownerStillCurrent(check)) return;
    const [grants, teams, people] = await Promise.all([
      ownerPaged('owner_supervisor_grant_list', check.organization),
      ownerPaged('owner_office_team_list', check.organization),
      ownerPaged('owner_office_people_list', check.organization)
    ]);
    if (!ownerStillCurrent(check)) return;
    ownerConsoleData = { organization: check.organization, capacity, grants, teams, people };
    const section = ownerCreateConsole();
    ownerCapacityUI(capacity);
    ownerSupervisorUI(grants);
    ownerEnrollmentUI(people, grants, teams);
    ownerInviteUI(capacity, teams);
    ownerSupervisorInviteNeedsRefresh = false;
    ownerSupervisorInviteUI();
    ownerRosterUI(people, teams);
    const handoffTeam=section.querySelector('#owner-handoff-team');
    const prior=handoffTeam.value;
    handoffTeam.replaceChildren(new Option('Choose active team',''));
    for (const team of teams.filter(t=>t.active)) handoffTeam.add(new Option(team.team_name,team.team_id));
    if ([...handoffTeam.options].some(o=>o.value===prior)) handoffTeam.value=prior;
    ownerPeopleUI(people);
    if (force) {
      section.open = true;
      document.getElementById('owner-access-review-panel')?.classList.add('hidden');
    }
    ownerStatus(capacity.recent_authentication === true
      ? 'Current owner entitlement verified by the server.'
      : 'Owner access verified. Confirm your identity when you make a protected change.');
  } catch (error) {
    if (!ownerStillCurrent(check)) return;
    if (ownerConsoleData?.organization === check.organization && error?.status !== 401 && error?.status !== 403) {
      ownerStatus('Office access could not be refreshed. The last verified view remains; retry Refresh office access.', true);
      return;
    }
    ownerFinishFreshPrompt(false);
    ownerConsoleData = null;
    document.getElementById('owner-office-console')?.remove();
    // Explicit authorization denial or a different identity never retains owner controls.
  }
}
