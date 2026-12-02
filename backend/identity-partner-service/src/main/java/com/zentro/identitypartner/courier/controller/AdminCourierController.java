package com.zentro.identitypartner.courier.controller;


import com.zentro.identitypartner.courier.dto.CourierProfile;
import com.zentro.identitypartner.courier.dto.CreateCourierAdminRequest;
import com.zentro.identitypartner.courier.dto.UpdateCourierProfileRequest;
import com.zentro.identitypartner.courier.service.CourierProfileService;
import com.zentro.identitypartner.user.validation.UserInputRules;
import jakarta.validation.Valid;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/admin/couriers")
@PreAuthorize("hasRole('DISPATCHER')")
public class AdminCourierController {
  private final CourierProfileService courierService;

  public AdminCourierController(CourierProfileService courierService) {
    this.courierService = courierService;
  }

  @GetMapping
  public List<CourierProfile> listCouriers(
      @RequestParam(name = "status", required = false) String status,
      @RequestParam(name = "active", required = false) Boolean active,
      @RequestParam(name = "zone", required = false) String zone,
      @RequestParam(name = "search", required = false) String search) {
    String validatedStatus = UserInputRules.statusFilter(status);
    return courierService.listCouriers(validatedStatus, active, zone, search);
  }

  @PostMapping
  @ResponseStatus(HttpStatus.CREATED)
  public CourierProfile createCourier(
      @AuthenticationPrincipal Jwt actor,
      @Valid @RequestBody CreateCourierAdminRequest request) {
    return courierService.createCourierByAdmin(request, actor);
  }

  @GetMapping("/{courierId}")
  public CourierProfile getCourier(@PathVariable("courierId") UUID courierId) {
    return courierService.getByCourierId(courierId);
  }

  @PatchMapping("/{courierId}")
  public CourierProfile updateCourier(
      @PathVariable("courierId") UUID courierId,
      @Valid @RequestBody UpdateCourierProfileRequest request) {
    return courierService.updateCourierProfile(courierId, request);
  }

  @DeleteMapping("/{courierId}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  public void deleteCourier(
      @PathVariable("courierId") UUID courierId,
      @AuthenticationPrincipal Jwt actor) {
    courierService.deleteCourier(courierId, actor);
  }
}
