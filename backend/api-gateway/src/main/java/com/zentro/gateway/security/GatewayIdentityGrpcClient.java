package com.zentro.gateway.security;

import com.zentro.contracts.identity.v1.IdentityPartnerServiceGrpc;
import com.zentro.contracts.identity.v1.ValidateMerchantApiKeyRequest;
import com.zentro.contracts.identity.v1.ValidateMerchantApiKeyResponse;
import io.grpc.CallOptions;
import io.grpc.Channel;
import io.grpc.ClientCall;
import io.grpc.ClientInterceptor;
import io.grpc.ForwardingClientCall;
import io.grpc.ManagedChannel;
import io.grpc.ManagedChannelBuilder;
import io.grpc.Metadata;
import io.grpc.MethodDescriptor;
import io.grpc.Status;
import io.grpc.StatusRuntimeException;
import java.util.concurrent.TimeUnit;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/** Calls S1's narrowly authorized API-key validation RPC using a Gateway SERVICE JWT. */
@Component
public class GatewayIdentityGrpcClient {
  private static final Metadata.Key<String> AUTHORIZATION =
      Metadata.Key.of("authorization", Metadata.ASCII_STRING_MARSHALLER);

  private final ManagedChannel channel;
  private final IdentityPartnerServiceGrpc.IdentityPartnerServiceBlockingStub stub;
  private final GatewayServiceTokenProvider tokens;

  public GatewayIdentityGrpcClient(
      GatewayServiceTokenProvider tokens,
      @Value("${zentro.identity.grpc-host:zentro-identity-partner-service}") String host,
      @Value("${zentro.identity.grpc-port:9081}") int port) {
    this.tokens = tokens;
    this.channel = ManagedChannelBuilder.forAddress(host, port)
        .usePlaintext()
        .intercept(new ServiceBearerInterceptor(tokens))
        .build();
    this.stub = IdentityPartnerServiceGrpc.newBlockingStub(channel);
  }

  public ValidateMerchantApiKeyResponse validateMerchantApiKey(String secret) {
    try {
      return stub.withDeadlineAfter(4, TimeUnit.SECONDS)
          .validateMerchantApiKey(ValidateMerchantApiKeyRequest.newBuilder().setSecret(secret).build());
    } catch (StatusRuntimeException error) {
      Status.Code code = error.getStatus().getCode();
      if (code == Status.Code.UNAUTHENTICATED) tokens.invalidate();
      throw error;
    }
  }

  @jakarta.annotation.PreDestroy
  public void shutdown() {
    if (!channel.isShutdown()) channel.shutdown();
  }

  private static final class ServiceBearerInterceptor implements ClientInterceptor {
    private final GatewayServiceTokenProvider tokens;
    private ServiceBearerInterceptor(GatewayServiceTokenProvider tokens) { this.tokens = tokens; }

    @Override
    public <ReqT, RespT> ClientCall<ReqT, RespT> interceptCall(
        MethodDescriptor<ReqT, RespT> method, CallOptions callOptions, Channel next) {
      return new ForwardingClientCall.SimpleForwardingClientCall<>(next.newCall(method, callOptions)) {
        @Override
        public void start(Listener<RespT> listener, Metadata headers) {
          headers.put(AUTHORIZATION, "Bearer " + tokens.token());
          super.start(listener, headers);
        }
      };
    }
  }
}
