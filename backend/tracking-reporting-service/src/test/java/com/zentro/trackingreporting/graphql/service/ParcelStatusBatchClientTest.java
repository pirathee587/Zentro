package com.zentro.trackingreporting.graphql.service;

import static org.assertj.core.api.Assertions.assertThat;

import com.zentro.contracts.parcel.v1.GetParcelRequest;
import com.zentro.contracts.parcel.v1.GetParcelStatusesRequest;
import com.zentro.contracts.parcel.v1.GetParcelStatusesResponse;
import com.zentro.contracts.parcel.v1.ParcelPricingServiceGrpc;
import com.zentro.contracts.parcel.v1.ParcelResponse;
import io.grpc.ManagedChannelBuilder;
import io.grpc.ServerBuilder;
import io.grpc.Status;
import io.grpc.stub.StreamObserver;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import java.util.stream.IntStream;
import org.junit.jupiter.api.Test;

class ParcelStatusBatchClientTest {
  @Test void chunksCurrentRequestsAndFallsBackOnlyForAnOlderServer() throws Exception {
    var singleCalls = new AtomicInteger();
    var batchSizes = new CopyOnWriteArrayList<Integer>();
    var responseStatus = new AtomicReference<>(Status.OK);
    var server = ServerBuilder.forPort(0).addService(new ParcelPricingServiceGrpc.ParcelPricingServiceImplBase() {
      @Override public void getParcelStatuses(GetParcelStatusesRequest request,
          StreamObserver<GetParcelStatusesResponse> observer) {
        batchSizes.add(request.getParcelIdsCount());
        var status = responseStatus.get();
        if (!status.isOk()) {
          observer.onError(status.asRuntimeException());
          return;
        }
        observer.onNext(GetParcelStatusesResponse.newBuilder()
            .addAllParcels(request.getParcelIdsList().stream().map(ParcelStatusBatchClientTest::row).toList()).build());
        observer.onCompleted();
      }

      @Override public void getParcel(GetParcelRequest request, StreamObserver<ParcelResponse> observer) {
        singleCalls.incrementAndGet();
        observer.onNext(row(request.getParcelId()));
        observer.onCompleted();
      }
    }).build().start();
    var channel = ManagedChannelBuilder.forAddress("127.0.0.1", server.getPort()).usePlaintext().build();
    try {
      var client = new ParcelPricingGrpcClient(channel, null);
      List<UUID> ids = IntStream.range(0, 102).mapToObj(index -> UUID.randomUUID()).toList();
      assertThat(client.getParcelStatuses(ids)).hasSize(102);
      assertThat(batchSizes).containsExactly(100, 2);
      assertThat(singleCalls.get()).isZero();
      responseStatus.set(Status.UNAVAILABLE);
      assertThat(client.getParcelStatuses(ids)).isEmpty();
      assertThat(singleCalls.get()).isZero();
      responseStatus.set(Status.UNIMPLEMENTED);
      assertThat(client.getParcelStatuses(ids.subList(0, 2))).extracting(ParcelResponse::getParcelId)
          .containsExactly(ids.get(0).toString(), ids.get(1).toString());
      assertThat(singleCalls.get()).isEqualTo(2);
    } finally {
      channel.shutdownNow();
      server.shutdownNow();
    }
  }

  private static ParcelResponse row(String id) {
    return ParcelResponse.newBuilder().setParcelId(id).setTrackingNumber("ZT-FIXTURE")
        .setStatus("IN_TRANSIT").build();
  }
}
