package com.zentro.identitypartner.grpc.security;

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import io.grpc.*;
import java.io.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.security.oauth2.jwt.*;

class GrpcSecurityInterceptorTest {
  static final String SYNTHETIC_TOKEN = "synthetic-nonworking-shared-token";
  @SuppressWarnings("unchecked")
  ServerCall<String, String> call() {
    ServerCall<String, String> call = mock(ServerCall.class);
    var marshaller = new MethodDescriptor.Marshaller<String>() {
      public InputStream stream(String value) { return InputStream.nullInputStream(); }
      public String parse(InputStream stream) { return ""; }
    };
    when(call.getMethodDescriptor()).thenReturn(MethodDescriptor.<String,String>newBuilder()
        .setType(MethodDescriptor.MethodType.UNARY).setFullMethodName("zentro.identity.v1.IdentityPartnerService/GetMerchantStatus")
        .setRequestMarshaller(marshaller).setResponseMarshaller(marshaller).build());
    return call;
  }
  @SuppressWarnings("unchecked") ServerCallHandler<String, String> next() {
    ServerCallHandler<String,String> next = mock(ServerCallHandler.class);
    when(next.startCall(any(), any())).thenReturn(new ServerCall.Listener<>() {});
    return next;
  }
  @Test void missingOrWhitespaceConfigurationRejectsBlankAndSuppliedSharedHeaders() {
    for (String configured : Arrays.asList(null, "", " ")) for (String supplied : List.of("", " ", SYNTHETIC_TOKEN)) {
      var call = call(); var next = next(); var headers = new Metadata();
      headers.put(GrpcSecurityInterceptor.INTERNAL_TOKEN_METADATA_KEY, supplied);
      new GrpcSecurityInterceptor(configured, null).interceptCall(call, headers, next);
      verify(next, never()).startCall(any(), any());
      verify(call).close(argThat(status -> status.getCode() == Status.Code.UNAUTHENTICATED), any());
    }
  }
  @Test void anExplicitMatchingSharedTokenStillAuthenticates() {
    var call = call(); var next = next(); var headers = new Metadata();
    headers.put(GrpcSecurityInterceptor.INTERNAL_TOKEN_METADATA_KEY, SYNTHETIC_TOKEN);
    headers.put(GrpcSecurityInterceptor.INTERNAL_SERVICE_METADATA_KEY, "parcel-pricing-service");
    new GrpcSecurityInterceptor(SYNTHETIC_TOKEN, null).interceptCall(call, headers, next);
    verify(next).startCall(any(), any()); verify(call, never()).close(any(), any());
  }
  @Test void anIncorrectExplicitSharedTokenIsRejected() {
    var call = call(); var next = next(); var headers = new Metadata();
    headers.put(GrpcSecurityInterceptor.INTERNAL_TOKEN_METADATA_KEY, "synthetic-wrong-token");
    new GrpcSecurityInterceptor(SYNTHETIC_TOKEN, null).interceptCall(call, headers, next);
    verify(next, never()).startCall(any(), any());
    verify(call).close(argThat(status -> status.getCode() == Status.Code.UNAUTHENTICATED), any());
  }

  @Test void sharedInternalTokenCannotCrossServiceRpcAllowlist() {
    var call = call(); var next = next(); var headers = new Metadata();
    headers.put(GrpcSecurityInterceptor.INTERNAL_TOKEN_METADATA_KEY, SYNTHETIC_TOKEN);
    headers.put(GrpcSecurityInterceptor.INTERNAL_SERVICE_METADATA_KEY, "parcel-pricing-service");
    when(call.getMethodDescriptor()).thenReturn(MethodDescriptor.<String,String>newBuilder()
        .setType(MethodDescriptor.MethodType.UNARY)
        .setFullMethodName("zentro.identity.v1.IdentityPartnerService/ListCouriers")
        .setRequestMarshaller(new MethodDescriptor.Marshaller<>() {
          public InputStream stream(String value) { return InputStream.nullInputStream(); }
          public String parse(InputStream stream) { return ""; }
        }).setResponseMarshaller(new MethodDescriptor.Marshaller<>() {
          public InputStream stream(String value) { return InputStream.nullInputStream(); }
          public String parse(InputStream stream) { return ""; }
        }).build());

    new GrpcSecurityInterceptor(SYNTHETIC_TOKEN, null).interceptCall(call, headers, next);
    verify(next, never()).startCall(any(), any());
    verify(call).close(argThat(status -> status.getCode() == Status.Code.PERMISSION_DENIED), any());
  }
  @Test void theExistingServiceJwtPathWorksWithoutASharedToken() {
    var call = call(); var next = next(); var headers = new Metadata();
    headers.put(GrpcSecurityInterceptor.AUTHORIZATION_METADATA_KEY, "Bearer synthetic-jwt");
    JwtDecoder decoder = mock(JwtDecoder.class);
    when(decoder.decode("synthetic-jwt")).thenReturn(Jwt.withTokenValue("synthetic-jwt").header("alg", "synthetic")
        .subject("synthetic-service").claim("azp", "zentro-parcel-service")
        .claim("realm_access", Map.of("roles", List.of("SERVICE"))).build());
    new GrpcSecurityInterceptor("", decoder).interceptCall(call, headers, next);
    verify(next).startCall(any(), any()); verify(call, never()).close(any(), any());
  }

  @Test void serviceClientCannotReadCourierDirectoryWithMerchantIdentity() {
    var call = call(); var next = next(); var headers = new Metadata();
    headers.put(GrpcSecurityInterceptor.AUTHORIZATION_METADATA_KEY, "Bearer synthetic-jwt");
    JwtDecoder decoder = mock(JwtDecoder.class);
    when(decoder.decode("synthetic-jwt")).thenReturn(Jwt.withTokenValue("synthetic-jwt").header("alg", "synthetic")
        .subject("synthetic-service").claim("azp", "zentro-parcel-service")
        .claim("realm_access", Map.of("roles", List.of("SERVICE"))).build());
    when(call.getMethodDescriptor()).thenReturn(MethodDescriptor.<String,String>newBuilder()
        .setType(MethodDescriptor.MethodType.UNARY)
        .setFullMethodName("zentro.identity.v1.IdentityPartnerService/ListCouriers")
        .setRequestMarshaller(new MethodDescriptor.Marshaller<>() {
          public InputStream stream(String value) { return InputStream.nullInputStream(); }
          public String parse(InputStream stream) { return ""; }
        }).setResponseMarshaller(new MethodDescriptor.Marshaller<>() {
          public InputStream stream(String value) { return InputStream.nullInputStream(); }
          public String parse(InputStream stream) { return ""; }
        }).build());

    new GrpcSecurityInterceptor("", decoder).interceptCall(call, headers, next);
    verify(next, never()).startCall(any(), any());
    verify(call).close(argThat(status -> status.getCode() == Status.Code.PERMISSION_DENIED), any());
  }

  @Test void merchantApiKeyValidationIsRestrictedToGatewayAndParcelServiceAccounts() {
    for (String clientId : List.of("zentro-gateway-service", "zentro-parcel-service")) {
      var call = call(); var next = next(); var headers = new Metadata();
      var original = call.getMethodDescriptor();
      when(call.getMethodDescriptor()).thenReturn(original.toBuilder()
          .setFullMethodName("zentro.identity.v1.IdentityPartnerService/ValidateMerchantApiKey").build());
      headers.put(GrpcSecurityInterceptor.AUTHORIZATION_METADATA_KEY, "Bearer synthetic-jwt");
      JwtDecoder decoder = mock(JwtDecoder.class);
      when(decoder.decode("synthetic-jwt")).thenReturn(Jwt.withTokenValue("synthetic-jwt").header("alg", "synthetic")
          .subject("synthetic-service").claim("azp", clientId)
          .claim("realm_access", Map.of("roles", List.of("SERVICE"))).build());

      new GrpcSecurityInterceptor("", decoder).interceptCall(call, headers, next);

      verify(next).startCall(any(), any());
      verify(call, never()).close(any(), any());
    }

    for (String clientId : List.of("zentro-notification-service", "zentro-parcel-service")) {
      var call = call(); var next = next(); var headers = new Metadata();
      var original = call.getMethodDescriptor();
      when(call.getMethodDescriptor()).thenReturn(original.toBuilder()
          .setFullMethodName("zentro.identity.v1.IdentityPartnerService/ValidateMerchantApiKey").build());
      headers.put(GrpcSecurityInterceptor.AUTHORIZATION_METADATA_KEY, "Bearer synthetic-jwt");
      JwtDecoder decoder = mock(JwtDecoder.class);
      String role = clientId.equals("zentro-parcel-service") ? "DISPATCHER" : "SERVICE";
      when(decoder.decode("synthetic-jwt")).thenReturn(Jwt.withTokenValue("synthetic-jwt").header("alg", "synthetic")
          .subject("synthetic-caller").claim("azp", clientId)
          .claim("realm_access", Map.of("roles", List.of(role))).build());

      new GrpcSecurityInterceptor("", decoder).interceptCall(call, headers, next);

      verify(next, never()).startCall(any(), any());
      verify(call).close(argThat(status -> status.getCode() == Status.Code.PERMISSION_DENIED), any());
    }
  }

  @Test void notificationDirectoryRequiresS5ServiceIdentityAndServiceRole() {
    for(String client:List.of("zentro-notification-service","zentro-tracking-service")) {
      for(String role:List.of("SERVICE","DISPATCHER","CUSTOMER")) {
        var call=call(); var next=next(); var headers=new Metadata();
        var original=call.getMethodDescriptor();
        when(call.getMethodDescriptor()).thenReturn(original.toBuilder()
            .setFullMethodName("zentro.identity.v1.IdentityPartnerService/ResolveNotificationRecipients").build());
        headers.put(GrpcSecurityInterceptor.AUTHORIZATION_METADATA_KEY,"Bearer synthetic");
        JwtDecoder decoder=mock(JwtDecoder.class);
        when(decoder.decode("synthetic")).thenReturn(Jwt.withTokenValue("synthetic").header("alg","none")
            .subject("synthetic").claim("azp",client).claim("realm_access",Map.of("roles",List.of(role))).build());
        new GrpcSecurityInterceptor("",decoder).interceptCall(call,headers,next);
        if(client.equals("zentro-notification-service") && role.equals("SERVICE")) verify(next).startCall(any(),any());
        else verify(call).close(argThat(status->status.getCode()==Status.Code.PERMISSION_DENIED),any());
      }
    }
  }
}
