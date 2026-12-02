package com.zentro.identitypartner.courier.dto;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

public record CreateCourierAdminRequest(
    @NotBlank(message = "Courier name is required")
    @Size(min = 2, max = 100, message = "Name must be between 2 and 100 characters")
    String name,

    @NotBlank(message = "Email is required")
    @Email(message = "Must be a valid email address")
    String email,

    @Pattern(regexp = "^(\\+?[0-9]{9,15})?$", message = "Phone must be a valid phone number (9-15 digits, optional leading +)")
    @Size(max = 32, message = "Phone must not exceed 32 characters")
    String phone,

    @Size(max = 64, message = "Assigned zone must not exceed 64 characters")
    String assignedZone,

    @Pattern(regexp = "^(BICYCLE|MOTORCYCLE|CAR|VAN|TRUCK)$", message = "Vehicle type must be BICYCLE, MOTORCYCLE, CAR, VAN, or TRUCK")
    String vehicleType
) {}
