<#import "template.ftl" as layout>
<#import "field.ftl" as field>
<#import "buttons.ftl" as buttons>
<#import "passkeys.ftl" as passkeys>
<#-- Keycloak shows its standard "reauthenticate" message when prompt=login meets an existing
     SSO session. Render the normal form for it: auto-restarting the flow here re-enters the
     same prompt=login request and loops forever. Expired actions use login-page-expired.ftl. -->
<@layout.registrationLayout displayMessage=true displayInfo=realm.password && realm.registrationAllowed && !registrationDisabled??; section>
  <#if section = "header">
    <span class="zentro-login-brand"><span class="zentro-login-mark" style="font-family: inherit; font-size: 16px;">⚡</span>SwiftDrop</span>
    <span class="zentro-login-title">${msg("loginAccountTitle")}</span>
    <span class="zentro-login-subtitle">Sign in to manage your deliveries and account.</span>
  <#elseif section = "form">
    <script>
      (function() {
        try {
          var params = new URLSearchParams(window.location.search);
          var redirectUri = params.get('redirect_uri');
          var origin = '';
          if (redirectUri) {
            try { origin = new URL(redirectUri).origin; } catch(e) {}
          }
          if (!origin) {
            var matchOrigin = document.cookie.match(/(?:^|;\s*)zentro_app_origin=([^;]+)/);
            if (matchOrigin) origin = decodeURIComponent(matchOrigin[1]);
          }
          if (origin && window.self === window.top) {
            var matchEntry = document.cookie.match(/(?:^|;\s*)zentro_entry_point=([^;]+)/);
            var entry = matchEntry ? decodeURIComponent(matchEntry[1]) : '';
            var target = origin + '/login';
            var query = [];
            if (entry) query.push('entryPoint=' + encodeURIComponent(entry));
            if (params.get('login_hint')) query.push('login_hint=' + encodeURIComponent(params.get('login_hint')));
            if (params.get('direct') !== 'true') {
              if (query.length > 0) target += '?' + query.join('&');
              window.location.replace(target);
              return;
            }
          }
        } catch(e) {}
      })();
    </script>

    <div id="kc-form"><div id="kc-form-wrapper">
      <#if realm.password>
        <form id="kc-form-login" class="${properties.kcFormClass!}" onsubmit="login.disabled = true; return true;" action="${url.loginAction}" method="post" novalidate="novalidate">
          <#if login.username?? && login.username?has_content>
            <div class="zentro-email-chip" id="zentro-email-chip">
              <span id="zentro-chip-text">${login.username}</span>
              <button type="button" id="zentro-change-btn">Change</button>
            </div>
            <div id="zentro-username-wrapper" style="display: none; margin-bottom: 16px;">
              <#assign label><#if !realm.loginWithEmailAllowed>${msg("username")}<#elseif !realm.registrationEmailAsUsername>${msg("usernameOrEmail")}<#else>${msg("email")}</#if></#assign>
              <@field.input name="username" label=label error=messagesPerField.getFirstError('username','password') autofocus=false autocomplete="username" value=login.username />
              <div style="text-align: right; margin-top: 6px;">
                <a id="zentro-back-app-link" href="#" style="font-size: 12px; color: var(--bronze); text-decoration: none; font-weight: 600;">← Change from SwiftDrop sign in</a>
              </div>
            </div>
            <@field.password name="password" label=msg("password") error=messagesPerField.getFirstError('password','username') forgotPassword=realm.resetPasswordAllowed autofocus=true autocomplete="current-password">
              <#if realm.rememberMe><@field.checkbox name="rememberMe" label=msg("rememberMe") value=login.rememberMe?? /></#if>
            </@field.password>
          <#elseif usernameHidden??>
            <@field.password name="password" label=msg("password") error=messagesPerField.getFirstError('password','username') forgotPassword=realm.resetPasswordAllowed autofocus=true autocomplete="current-password" />
          <#else>
            <#assign label><#if !realm.loginWithEmailAllowed>${msg("username")}<#elseif !realm.registrationEmailAsUsername>${msg("usernameOrEmail")}<#else>${msg("email")}</#if></#assign>
            <@field.input name="username" label=label error=messagesPerField.getFirstError('username','password') autofocus=true autocomplete="username" value=login.username!'' />
            <@field.password name="password" label=msg("password") error=messagesPerField.getFirstError('password') forgotPassword=realm.resetPasswordAllowed autofocus=false autocomplete="current-password">
              <#if realm.rememberMe><@field.checkbox name="rememberMe" label=msg("rememberMe") value=login.rememberMe?? /></#if>
            </@field.password>
          </#if>
          <input type="hidden" id="id-hidden-input" name="credentialId" <#if auth.selectedCredential?has_content>value="${auth.selectedCredential}"</#if>/>
          <@buttons.loginButton />
        </form>
      </#if>
    </div></div>
    <script>
      (function() {
        var changeBtn = document.getElementById('zentro-change-btn');
        var chip = document.getElementById('zentro-email-chip');
        var wrapper = document.getElementById('zentro-username-wrapper');
        var input = document.getElementById('username');
        if (changeBtn && chip && wrapper) {
          changeBtn.addEventListener('click', function(e) {
            e.preventDefault();
            chip.style.display = 'none';
            wrapper.style.display = 'block';
            if (input) {
              input.focus();
              input.select();
            }
          });
        }
        var backLink = document.getElementById('zentro-back-app-link');
        if (backLink) {
          var match = document.cookie.match(/(?:^|;\s*)zentro_app_origin=([^;]+)/);
          var entry = document.cookie.match(/(?:^|;\s*)zentro_entry_point=([^;]+)/);
          var origin = match ? decodeURIComponent(match[1]) : window.location.origin;
          var path = entry && decodeURIComponent(entry[1]) === 'staff' ? '/staff/login'
                   : entry && decodeURIComponent(entry[1]) === 'merchant' ? '/merchant/login'
                   : '/login';
          backLink.href = origin + path;
        }
      })();
    </script>
    <@passkeys.conditionalUIData />
  <#elseif section = "socialProviders">
    <#if realm.password && social.providers?? && social.providers?has_content>
      <div id="kc-social-providers" class="zentro-social-providers">
        <div class="zentro-social-divider"><span>or continue with</span></div>
        <#list social.providers as p>
          <a id="social-${p.alias}" class="zentro-social-button" href="${p.loginUrl}">
            <span class="zentro-social-icon" aria-hidden="true"><#if p.alias == "google">G<#else>${p.alias?substring(0, 1)?upper_case}</#if></span>
            <span>Continue with ${p.displayName!}</span>
          </a>
        </#list>
      </div>
    </#if>
  </#if>
</@layout.registrationLayout>
