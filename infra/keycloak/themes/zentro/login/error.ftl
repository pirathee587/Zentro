<#import "template.ftl" as layout>
<@layout.registrationLayout displayMessage=false; section>
  <#if section = "header">
    <span class="zentro-login-brand"><span class="zentro-login-mark" style="font-family: inherit; font-size: 16px;">⚡</span>SwiftDrop</span>
    <span class="zentro-login-title">Sign in to your account</span>
    <span class="zentro-login-subtitle">Sign in to manage your deliveries and account.</span>
  <#elseif section = "form">
    <div id="kc-form"><div id="kc-form-wrapper">
      <div class="alert alert-error pf-v5-c-alert pf-m-danger" role="alert" aria-live="assertive" style="display: flex; align-items: flex-start; gap: 10px; margin-bottom: 20px; padding: 12px 16px; border-radius: 12px; border: 1px solid #ef4444; background: rgba(239, 68, 68, 0.08); color: #ef4444; font-size: 14px; font-weight: 500; line-height: 1.5;">
        <svg style="flex-shrink: 0; margin-top: 1px;" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#ef4444" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="12" cy="12" r="10" />
          <line x1="12" y1="8" x2="12" y2="12" />
          <line x1="12" y1="16" x2="12.01" y2="16" />
        </svg>
        <span><#if message?? && message.summary??>${kcSanitize(message.summary)?no_esc}<#else>Authentication error occurred. Please try again.</#if></span>
      </div>

      <form id="kc-form-login" class="${properties.kcFormClass!}" action="${url.loginUrl}" method="get">
        <div class="pf-v5-c-form__group">
          <label class="pf-v5-c-form__label" for="username">
            <span class="pf-v5-c-form__label-text">${msg("usernameOrEmail")}</span>
          </label>
          <span class="pf-v5-c-form-control">
            <input id="username" class="pf-v5-c-form-control" name="username" type="text" autofocus autocomplete="username" placeholder="you@example.com" required />
          </span>
        </div>
        <div class="pf-v5-c-form__group pf-m-action" style="margin-top: 20px;">
          <button class="pf-v5-c-button pf-m-primary pf-m-block" type="submit" style="width: 100%;">
            Continue securely
          </button>
        </div>
      </form>
    </div></div>
  </#if>
</@layout.registrationLayout>
