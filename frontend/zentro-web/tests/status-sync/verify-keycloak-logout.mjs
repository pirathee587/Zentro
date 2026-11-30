import { execFileSync, spawn } from 'node:child_process';
import { chromium } from 'playwright';
import { mkdtempSync, writeFileSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID, randomBytes, createHash } from 'node:crypto';
import assert from 'node:assert/strict';

const app = 'http://localhost:28174';
const api = 'http://127.0.0.1:28175';
const roles = { CUSTOMER: '/customer', COURIER: '/courier', DISPATCHER: '/dispatcher', MERCHANT: '/merchant/dashboard' };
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
  }],
  users: Object.keys(roles).map(role => ({
    username: role.toLowerCase(), enabled: true, emailVerified: true, email: role.toLowerCase()+'@fixture.test',
    firstName: 'Synthetic',lastName: role,realmRoles:[role], credentials:[{type:'password',value:password,temporary:false}],
  })),
}));

function docker(...args) { return execFileSync('docker', args, {encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim(); }
async function ready(url, name) {
  const deadline = Date.now() + 120000;
  while (Date.now() < deadline) {
    if (await fetch(url,{signal:AbortSignal.timeout(2500)}).then(r=>r.ok).catch(()=>false)) return;
    await new Promise(r=>setTimeout(r,500));
  }
  throw Error(name + ' did not become ready');
}
async function openPortal(page, role) {
  await page.goto(app + '/login', {waitUntil:'domcontentloaded'});
  await page.evaluate(async ({route}) => {
    // Use the app's ordinary OIDC flow storage and callback, with the local realm's login screen.
    const config = await import('/src/shared/auth/oidcConfig.ts');
    const sdk = await import('/node_modules/.vite/deps/oidc-client-ts.js');
    const userManager = new sdk.UserManager(config.oidcConfig);
    setTimeout(() => void userManager.signinRedirect({state:{returnTo:route,entryPoint:route.startsWith('/merchant')?'merchant':'customer'},extraQueryParams:{prompt:'login'}}), 100);
  }, {route:roles[role]});
  await page.locator('#username').fill(role.toLowerCase());
  await page.locator('#password').fill(password);
  await page.locator('#kc-login').click();
  await page.waitForURL(url => url.origin === app && url.pathname.startsWith(roles[role]),{timeout:25000});
  await page.locator('.' + role.toLowerCase() + '-portal').first().waitFor({timeout:25000});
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
(async () => {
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
    vite=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','localhost','--port','28174','--strictPort'],
      {env:{...process.env,VITE_API_BASE_URL:api,VITE_KEYCLOAK_URL:kc,VITE_KEYCLOAK_REALM:realm,VITE_KEYCLOAK_CLIENT_ID:'zentro-web'},stdio:'ignore',windowsHide:true});
    await ready(app+'/login','Isolated frontend');
    browser=await chromium.launch({channel:'chrome'});
    for (const role of Object.keys(roles)) {
      const context=await browser.newContext();
      try {
        await context.route('**/*', route => {
          const u=new URL(route.request().url());
          if (u.origin===app || u.origin===kc) return route.continue();
          if (u.origin!==api) return route.abort();
          if (u.pathname==='/api/v1/users/me' && route.request().headers().authorization) {
            const token=route.request().headers().authorization.split(' ')[1];
            const claims=JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString());
            return route.fulfill({json:{id:claims.sub,name:'Synthetic '+role,roles:[role],merchantStatus:'APPROVED',accountStatus:'ACTIVE'}});
          }
          return route.fulfill({status:404,json:{code:'FIXTURE'}});
        });
        const page=await context.newPage();
        await openPortal(page,role);
        console.log(role + ': authenticated in the isolated realm');
        const tab=await context.newPage();
        await tab.goto(app+roles[role],{waitUntil:'domcontentloaded'});
        const userStorage=await page.evaluate(()=>Object.keys(sessionStorage).filter(k=>k.startsWith('oidc.user:')).map(k=>[k,sessionStorage.getItem(k)]));
        await tab.evaluate(storage => storage.forEach(([k,v])=>sessionStorage.setItem(k,v)),userStorage);
        await tab.goto(app+roles[role],{waitUntil:'domcontentloaded'});
        await tab.locator('.'+role.toLowerCase()+'-portal').first().waitFor({timeout:15000});
        await page.locator('button[aria-label*="profile" i],button[aria-label*="account" i]').first().click();
        const end=page.waitForRequest(url=>url.url().startsWith(kc+'/realms/'+realm+'/protocol/openid-connect/logout'),{timeout:15000});
        await page.getByRole('button',{name:'Sign out'}).click();
        await end;
        await page.waitForURL(url=>url.origin===app && url.pathname==='/',{timeout:20000});
        await assertSessionEnded(context,kc);
        await tab.waitForFunction(()=>!Object.keys(sessionStorage).some(k=>k.startsWith('oidc.user:')));
        await page.reload({waitUntil:'domcontentloaded'});
        await page.goto(app+roles[role],{waitUntil:'domcontentloaded'});
        await page.waitForURL(url=>url.origin===app && url.pathname==='/login',{timeout:15000});
        await page.goBack({waitUntil:'domcontentloaded'});
        assert.equal(new URL(page.url()).origin,app);
        assert.equal(await page.locator('.'+role.toLowerCase()+'-portal').count(),0);
        await openPortal(page,role);
        console.log(role+': login, cross-tab logout, refresh, protected route, back and re-login passed');
      } catch(error) {
        console.log(role+': '+error.name+' '+String(error.message).split('\n')[0].replace(/\/realms\/[^ ]+/g,'/[oidc]'));
        process.exitCode=1;
      } finally { await context.close(); }
    }
  } finally {
    if(browser) await browser.close();
    if(vite) vite.kill();
    try { if(container) docker('stop',container); }
    finally { unlinkSync(realmPath); rmdirSync(fixture); }
  }
})().catch(error=>{console.log(error.message);process.exitCode=1;});
