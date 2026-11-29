package com.zentro.parcelpricing.integration;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.zentro.security.config.KeycloakRealmRoleConverter;
import com.zentro.security.config.ZentroSecurityProperties;
import com.zentro.security.error.ProblemDetailsSecurityHandlers;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationConverter;
import org.springframework.security.oauth2.server.resource.web.authentication.BearerTokenAuthenticationFilter;
import org.springframework.security.web.SecurityFilterChain;

/** Adds the scoped API-key filter while preserving S2's stateless JWT security defaults. */
@Configuration
public class MerchantApiKeySecurityConfiguration {
  @Bean
  MerchantApiKeyAuthenticationFilter merchantApiKeyAuthenticationFilter(
      IdentityPartnerGrpcClient identity, ObjectMapper mapper) {
    return new MerchantApiKeyAuthenticationFilter(identity, mapper);
  }

  @Bean
  SecurityFilterChain zentroSecurityFilterChain(
      HttpSecurity http, JwtDecoder decoder, ObjectMapper mapper,
      ZentroSecurityProperties properties, MerchantApiKeyAuthenticationFilter apiKeyFilter) throws Exception {
    JwtAuthenticationConverter converter = new JwtAuthenticationConverter();
    converter.setJwtGrantedAuthoritiesConverter(new KeycloakRealmRoleConverter());
    return http.csrf(csrf -> csrf.disable())
        .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
        .authorizeHttpRequests(registry -> {
          registry.requestMatchers("/actuator/health", "/actuator/health/**", "/v3/api-docs/**").permitAll();
          if (properties.publicGetPaths() != null && !properties.publicGetPaths().isEmpty()) {
            registry.requestMatchers(HttpMethod.GET, properties.publicGetPaths().toArray(String[]::new)).permitAll();
          }
          registry.anyRequest().authenticated();
        })
        .addFilterBefore(apiKeyFilter, BearerTokenAuthenticationFilter.class)
        .oauth2ResourceServer(oauth -> oauth.jwt(jwt -> jwt.decoder(decoder).jwtAuthenticationConverter(converter))
            .authenticationEntryPoint(ProblemDetailsSecurityHandlers.authenticationEntryPoint(mapper)))
        .exceptionHandling(errors -> errors.accessDeniedHandler(ProblemDetailsSecurityHandlers.accessDeniedHandler(mapper)))
        .build();
  }
}
