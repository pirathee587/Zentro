package com.zentro.dispatchcourier.courier.service;

import com.zentro.contracts.parcel.v1.ParcelResponse;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.stereotype.Component;

/** S3's internal parcel operations are exclusively gRPC calls to S2. */
@Component
public class ParcelStatusClient {
  private final ParcelPricingGrpcClient grpcClient;

  public ParcelStatusClient(ParcelPricingGrpcClient grpcClient) {
    this.grpcClient = grpcClient;
  }

  public ParcelResponse getParcel(UUID parcelId) {
    var parcel = grpcClient.getParcel(parcelId);
    if (!parcelId.toString().equals(parcel.getParcelId())) {
      throw new IllegalStateException("Parcel service returned a different parcel");
    }
    return parcel;
  }

  public Map<UUID, ParcelResponse> getParcelStatuses(List<UUID> parcelIds) {
    if (parcelIds == null || parcelIds.isEmpty()) return Map.of();
    var allowed = parcelIds.stream().collect(Collectors.toSet());
    return grpcClient.getParcelStatuses(parcelIds).stream()
        .filter(parcel -> {
          try {
            return allowed.contains(UUID.fromString(parcel.getParcelId()));
          } catch (IllegalArgumentException ignored) {
            return false;
          }
        })
        .collect(Collectors.toMap(parcel -> UUID.fromString(parcel.getParcelId()), Function.identity(), (a, b) -> a));
  }

  public String complete(UUID parcelId) {
    return grpcClient.completeDelivery(parcelId);
  }

  public Map<?, ?> updateCourierStatus(UUID parcelId, String targetStatus, String reason, String note,
      String courierSubject) {
    return grpcClient.updateCourierStatus(parcelId, targetStatus, reason, note, courierSubject);
  }
}
