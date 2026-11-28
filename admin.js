(() => {
  const $ = (selector) => document.querySelector(selector);
  let customerRows = [];
  let isAdmin = false;
  const safe = (value) => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const money = (value) => Number(value || 0).toLocaleString();

  function showPage() {
    document.querySelectorAll('.page').forEach(page => page.classList.toggle('active', page.id === 'page-admin'));
    document.querySelectorAll('.nav-link').forEach(link => link.classList.toggle('active', link.dataset.page === 'admin'));
    $('#crumb').textContent = 'Super Admin';
    $('#sidebar').classList.remove('open');
    location.hash = 'admin';
  }

  async function refreshAccess() {
    const auth = window.TellnetAuth;
    const user = auth?.getUser();
    const client = auth?.getClient();
    if (!user || !client) { isAdmin = false; $('#adminNav').hidden = true; return; }
    const { data, error } = await client.from('profiles').select('role,is_suspended').eq('id', user.id).maybeSingle();
    if (error || !data) { isAdmin = false; $('#adminNav').hidden = true; return; }
    if (data.is_suspended) {
      await client.auth.signOut();
      window.TellnetAuth.show('signin');
      return;
    }
    isAdmin = data.role === 'super_admin';
    $('#adminNav').hidden = !isAdmin;
    if (isAdmin && location.hash === '#admin') { showPage(); loadDashboard(); }
  }

  async function loadDashboard() {
    if (!isAdmin) return;
    const client = window.TellnetAuth.getClient();
    $('#adminCustomers').innerHTML = '<tr><td colspan="5">Loading customer records…</td></tr>';
    const [overview, customers] = await Promise.all([
      client.rpc('admin_overview'),
      client.rpc('admin_list_customers')
    ]);
    if (overview.error || customers.error) {
      const error = overview.error || customers.error;
      $('#adminCustomers').innerHTML = `<tr><td colspan="5">${safe(error.message)}. Check that admin-setup.sql has been run in Supabase.</td></tr>`;
      return;
    }
    const stats = overview.data || {};
    const cards = [
      ['Customers', stats.customers], ['Active customers', stats.active_customers],
      ['Credits outstanding', money(stats.credits_outstanding)], ['Tool runs', money(stats.tool_runs)]
    ];
    $('#adminStats').innerHTML = cards.map(([label, value]) => `<div class="admin-stat"><small>${safe(label)}</small><strong>${value ?? 0}</strong></div>`).join('');
    customerRows = customers.data || [];
    renderCustomers();
  }

  function renderCustomers() {
    const query = ($('#adminSearch').value || '').trim().toLowerCase();
    const rows = customerRows.filter(row => `${row.email || ''} ${row.display_name || ''}`.toLowerCase().includes(query));
    $('#adminCustomers').innerHTML = rows.length ? rows.map(row => `
      <tr>
        <td><strong>${safe(row.display_name || 'Customer')}</strong><small>${safe(row.email)}</small></td>
        <td><strong>${money(row.balance)}</strong></td>
        <td><span class="admin-status ${row.is_suspended ? 'suspended' : 'active'}">${row.is_suspended ? 'Suspended' : 'Active'}</span></td>
        <td>${row.created_at ? new Date(row.created_at).toLocaleDateString() : '—'}</td>
        <td><div class="admin-actions"><button class="mini-action" data-credit-user="${safe(row.user_id)}" data-credit-name="${safe(row.display_name || row.email)}">Adjust credits</button><button class="mini-action ${row.is_suspended ? '' : 'danger'}" data-suspend-user="${safe(row.user_id)}" data-suspended="${row.is_suspended ? 'true' : 'false'}">${row.is_suspended ? 'Restore' : 'Suspend'}</button></div></td>
      </tr>`).join('') : '<tr><td colspan="5">No customers match that search.</td></tr>';
  }

  function creditModal(userId, name) {
    window.openModal(`<div class="modal-icon tone-purple">✦</div><div class="eyebrow muted">CUSTOMER WALLET</div><h2 id="modalTitle">Adjust credits</h2><p>Change the available credits for ${safe(name)}. Every adjustment is recorded.</p><div class="modal-form"><label>Credit amount<input id="adminCreditAmount" type="number" step="1" min="-100000" max="100000" placeholder="e.g. 50 or -10"></label><label>Reason<input id="adminCreditReason" maxlength="200" value="Admin credit adjustment"></label><button class="primary-action" id="adminCreditSave">Save adjustment</button></div>`);
    $('#adminCreditSave').onclick = async () => {
      const amount = Number($('#adminCreditAmount').value);
      if (!Number.isInteger(amount) || amount === 0 || Math.abs(amount) > 100000) { toast('Enter a whole number other than zero.'); return; }
      const btn = $('#adminCreditSave'); btn.disabled = true;
      const { error } = await window.TellnetAuth.getClient().rpc('admin_adjust_credits', {
        p_user_id: userId, p_amount: amount, p_description: $('#adminCreditReason').value.trim() || 'Admin credit adjustment'
      });
      btn.disabled = false;
      if (error) { toast(error.message); return; }
      window.closeModal(); toast('Customer credits updated.'); loadDashboard();
    };
  }

  async function toggleSuspension(userId, currentlySuspended) {
    const action = currentlySuspended ? 'restore access to' : 'suspend';
    if (!confirm(`Are you sure you want to ${action} this customer?`)) return;
    const { error } = await window.TellnetAuth.getClient().rpc('admin_set_suspension', {
      p_user_id: userId, p_suspended: !currentlySuspended
    });
    if (error) { toast(error.message); return; }
    toast(currentlySuspended ? 'Customer access restored.' : 'Customer suspended.');
    loadDashboard();
  }

  document.addEventListener('click', event => {
    const nav = event.target.closest('#adminNav');
    if (nav) { event.preventDefault(); if (!isAdmin) return; showPage(); loadDashboard(); }
    const credit = event.target.closest('[data-credit-user]');
    if (credit) creditModal(credit.dataset.creditUser, credit.dataset.creditName);
    const suspend = event.target.closest('[data-suspend-user]');
    if (suspend) toggleSuspension(suspend.dataset.suspendUser, suspend.dataset.suspended === 'true');
  });

  document.addEventListener('DOMContentLoaded', () => {
    $('#adminRefresh').addEventListener('click', loadDashboard);
    $('#adminSearch').addEventListener('input', renderCustomers);
    window.addEventListener('tellnet-auth-changed', refreshAccess);
    refreshAccess();
    if (location.hash === '#admin') setTimeout(() => { if (isAdmin) { showPage(); loadDashboard(); } }, 800);
  });
})();
