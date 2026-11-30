import { execFileSync, spawn } from 'node:child_process';
import { chromium } from 'playwright';
import { mkdtempSync, writeFileSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID, randomBytes, createHash } from 'node:crypto';
import assert from 'node:assert/strict';

const app = 'http://localhost:28174';
const roles = { CUSTOMER: '/customer/history', COURIER: '/courier', DISPATCHER: '/dispatcher', MERCHANT: '/merchant/dashboard' };
const selectedRoles = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(roles);
assert.ok(selectedRoles.every(role => Object.hasOwn(roles, role)), 'Pass CUSTOMER, COURIER, DISPATCHER or MERCHANT');
const realm = 'logout-fixture';
const password = randomUUID();
const prefix = 'logout-' + randomUUID().slice(0,8);
const fixture = mkdtempSync(join(tmpdir(), 'zentro-logout-'));
const realmPath = join(fixture, 'realm.json');
writeFileSync(realmPath, JSON.stringify({
  realm, enabled: true, sslRequired: 'none', loginWithEmailAllowed: true,
  roles: { realm: Object.keys(roles).map(name => ({name})) },
  clients: [{
    clientId: 'zentro-web', enabled: true, publicClient: true, standardFlowEnabled: true,
    redirectUris: [app + '/*'], webOrigins: [app],
    attributes: {'post.logout.redirect.uris': app + '/*', 'pkce.code.challenge.method':'S256'},
    protocolMappers: [{
      name: 'Portal roles', protocol: 'openid-connect', protocolMapper: 'oidc-usermodel-realm-role-mapper',
      config: {'claim.name':'realm_access.roles', 'jsonType.label':'String', multivalued:'true',
        'id.token.claim':'true', 'access.token.claim':'true'},
    }],
  }],
  users: [...Object.keys(roles).map(role => [role, role.toLowerCase()]), ['CUSTOMER', 'different-customer']].map(([role, username]) => ({
    username, enabled: true, emailVerified: true, email: username+'@fixture.test',
    firstName: 'Synthetic',lastName: role,realmRoles:[role], credentials:[{type:'password',value:password,temporary:false}],
  })),
}));

function docker(...args) { return execFileSync('docker', args, {encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim(); }
async function ready(url, name) {
  const deadline = Date.now() + 240000;
  while (Date.now() < deadline) {
    const controller = new AbortController();
    const requestTimeout = setTimeout(() => controller.abort(), 2500);
    try {
      if (await fetch(url, {signal:controller.signal}).then(r=>r.ok).catch(()=>false)) return;
    } finally {
      clearTimeout(requestTimeout);
    }
    await new Promise(r=>setTimeout(r,500));
  }
  throw Error(name + ' did not become ready');
}
async function openPortal(page, role, username = role.toLowerCase()) {
  const login = new URL('/login', app);
  login.searchParams.set('returnTo', roles[role]);
  if (role === 'MERCHANT') login.searchParams.set('mode', 'merchant');
  await page.goto(login.toString(), {waitUntil:'domcontentloaded'});
  // Exercise the portal's explicit OIDC sign-in action through the local Keycloak login screen.
  await page.getByRole('button', {name:'Continue with Google'}).click();
  await page.locator('#username').fill(username);
  await page.locator('#password').fill(password);
  const callback = page.waitForRequest(request => {
    const url = new URL(request.url());
    return url.origin === app && url.pathname === '/callback';
  }, {timeout:60000});
  await page.locator('#kc-login').click();
  await callback;
  const portalRoot = '/' + roles[role].split('/')[1];
  await page.waitForURL(url => url.origin === app
    && (url.pathname === portalRoot || url.pathname.startsWith(portalRoot + '/')),{timeout:60000});
  await page.locator('.' + role.toLowerCase() + '-portal').first().waitFor({timeout:45000});
}
async function assertSessionEnded(context, keycloak) {
  const probe = await context.newPage();
  try {
    const target = new URL(keycloak + '/realms/' + realm + '/protocol/openid-connect/auth');
    const challenge = createHash('sha256').update(randomBytes(32).toString('base64url')).digest('base64url');
    target.search = new URLSearchParams({client_id:'zentro-web',redirect_uri:app+'/silent-callback',
      response_type:'code',scope:'openid',prompt:'none',code_challenge:challenge,code_challenge_method:'S256'});
    await probe.route(app + '/silent-callback**', route => route.fulfill({status:204}));
    const result = probe.waitForRequest(request => request.url().startsWith(app + '/silent-callback'));
    await probe.goto(target.toString()).catch(() => undefined);
    assert.equal(new URL((await result).url()).searchParams.get('error'),'login_required');
  } finally { await probe.close(); }
}
async function verifyLogout() {
  let container, vite, browser;
  try {
    container = docker('run','--rm','-d','--name',prefix,'-p','127.0.0.1::8080',
        '-e','JAVA_OPTS_APPEND=-XX:ActiveProcessorCount=2 -Xms128m -Xmx384m',
        '--mount','type=bind,source='+realmPath+',target=/opt/keycloak/data/import/fixture.json,readonly',
        'quay.io/keycloak/keycloak:26.3.3','start-dev','--import-realm');
    const port = docker('port',container,'8080/tcp').match(/^127\.0\.0\.1:(\d+)$/)?.[1];
    assert.ok(port,'Fixture port must bind only to loopback');
    const kc='http://127.0.0.1:'+port;
    try {
      await ready(kc+'/realms/'+realm+'/.well-known/openid-configuration','Isolated Keycloak');
    } catch (error) {
      let logs = '';
      try { logs = docker('logs',container); } catch { /* Report readiness as the primary error. */ }
      const lines = logs.split('\n').filter(line=>/ERROR|Exception|Listening on|Imported realm/i.test(line)).slice(-5);
      for (const line of lines) console.log(line);
      throw error;
    }
    console.log('Isolated Keycloak realm is ready');
    vite=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','localhost','--port','28174','--strictPort'],
      {env:{...process.env,VITE_API_BASE_URL:app,VITE_KEYCLOAK_URL:kc,VITE_KEYCLOAK_REALM:realm,VITE_KEYCLOAK_CLIENT_ID:'zentro-web'},stdio:'ignore',windowsHide:true});
    await ready(app+'/login','Isolated frontend');
    console.log('Isolated frontend is ready');
    browser=await chromium.launch({channel:'chrome'});
    for (const role of selectedRoles) {
      const context=await browser.newContext();
      let step = 'sign-in';
      try {
        await context.route('**/*', route => {
          const u=new URL(route.request().url());
          if (u.origin===kc) {
            if (u.pathname.endsWith('/protocol/openid-connect/auth') && u.searchParams.has('kc_idp_hint')) {
              u.searchParams.delete('kc_idp_hint');
              return route.continue({url:u.toString()});
            }
            return route.continue();
          }
          if (u.origin!==app) return route.abort();
          if (!u.pathname.startsWith('/api/') && u.pathname!=='/graphql') return route.continue();
          const auth = route.request().headers().authorization;
          if (auth && ['/api/v1/users/me', '/api/v1/parcels/mine'].includes(u.pathname)) {
            const token=auth.split(' ')[1];
            const claims=JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString());
            if (u.pathname === '/api/v1/parcels/mine' && role === 'CUSTOMER') {
              return route.fulfill({json:{items:[{ id:claims.sub,
                trackingRef:claims.preferred_username === 'different-customer' ? 'ZT-SECOND-SESSION' : 'ZT-FIRST-SESSION',
                status:'DELIVERED',createdAt:'2026-11-30T08:00:00Z',originCity:'Colombo',destinationCity:'Kandy',priceLkr:500 }]}});
            }
            return route.fulfill({json:{id:claims.sub,name:'Synthetic '+role,roles:[role],merchantStatus:'APPROVED',accountStatus:'ACTIVE'}});
          }
          return route.fulfill({status:404,json:{code:'FIXTURE'}});
        });
        const page=await context.newPage();
        await openPortal(page,role);
        if (role === 'CUSTOMER') {
          await page.goto(app + roles[role],{waitUntil:'commit'});
          await page.getByText('ZT-FIRST-SESSION',{exact:true}).first().waitFor({timeout:45000});
        }
        console.log(role + ': authenticated in the isolated realm');
        step = 'second tab';
        const tab=await context.newPage();
        await tab.goto(app+roles[role],{waitUntil:'domcontentloaded'});
        const userStorage=await page.evaluate(()=>Object.keys(sessionStorage).filter(k=>k.startsWith('oidc.user:')).map(k=>[k,sessionStorage.getItem(k)]));
        await tab.evaluate(storage => storage.forEach(([k,v])=>sessionStorage.setItem(k,v)),userStorage);
        await tab.goto(app+roles[role],{waitUntil:'domcontentloaded'});
        await tab.locator('.'+role.toLowerCase()+'-portal').first().waitFor({timeout:15000});
        step = 'RP-initiated logout';
        await page.locator('button[aria-label*="profile" i],button[aria-label*="account" i]').first().click();
        const end=page.waitForRequest(url=>url.url().startsWith(kc+'/realms/'+realm+'/protocol/openid-connect/logout'),{timeout:15000});
        await page.getByRole('button',{name:'Sign out'}).click();
        await end;
        await page.waitForURL(url=>url.origin===app && url.pathname==='/',{timeout:20000});
        step = 'Keycloak session probe';
        await assertSessionEnded(context,kc);
        step = 'cross-tab state cleanup';
        await tab.waitForFunction(()=>!Object.keys(sessionStorage).some(k=>k.startsWith('oidc.user:')));
        step = 'refresh and protected-route redirect';
        await page.reload({waitUntil:'domcontentloaded'});
        await page.goto(app+roles[role],{waitUntil:'commit'});
        await page.waitForURL(url=>url.origin===app && url.pathname==='/login',{timeout:45000});
        step = 'browser history';
        const onLanding = page.waitForURL(url => url.origin === app && url.pathname === '/',
          { waitUntil:'load', timeout:45000 });
        await page.goBack({waitUntil:'commit'});
        await onLanding;
        assert.equal(await page.locator('.'+role.toLowerCase()+'-portal').count(),0);
        const onLogin = page.waitForURL(url => url.origin === app && url.pathname === '/login',
          { waitUntil:'load', timeout:45000 });
        await page.goForward({waitUntil:'commit'});
        await onLogin;
        assert.equal(await page.locator('.'+role.toLowerCase()+'-portal').count(),0);
        step = 'explicit re-login';
        await openPortal(page,role,role === 'CUSTOMER' ? 'different-customer' : role.toLowerCase());
        if (role === 'CUSTOMER') {
          await page.goto(app + roles[role],{waitUntil:'commit'});
          await page.getByText('ZT-SECOND-SESSION',{exact:true}).first().waitFor({timeout:45000});
          assert.equal(await page.getByText('ZT-FIRST-SESSION',{exact:true}).count(),0);
        }
        console.log(role+': login, cross-tab logout, refresh, protected route, back, forward and re-login passed');
      } catch(error) {
        console.log(role+' ('+step+'): '+error.name+' '+String(error.message).split('\n')[0].replace(/\/realms\/[^ ]+/g,'/[oidc]'));
        process.exitCode=1;
      } finally { await context.close(); }
    }
  } finally {
    if(browser) await browser.close();
    if(vite) vite.kill();
    try { if(container) docker('stop',container); }
    finally { unlinkSync(realmPath); rmdirSync(fixture); }
  }
}

await verifyLogout().catch(error=>{console.log(error.message);process.exitCode=1;});
