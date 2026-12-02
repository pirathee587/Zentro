package com.zentro.identitypartner.user.controller;


import com.zentro.identitypartner.user.dto.AdminUpdateUserRequest;
import com.zentro.identitypartner.user.dto.UserProfile;
import com.zentro.identitypartner.user.service.UserProfileService;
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
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/admin/users")
@PreAuthorize("hasRole('DISPATCHER')")
public class AdminUserController {
  private final UserProfileService profiles;

  public AdminUserController(UserProfileService profiles) {
    this.profiles = profiles;
  }

  @GetMapping
  public List<UserProfile> listUsers(
      @RequestParam(name = "status", required = false) String status,
      @RequestParam(name = "search", required = false) String search,
      @RequestParam(name = "userOnly", defaultValue = "false") boolean userOnly) {
    return userOnly ? profiles.listUsers(status, search, true) : profiles.listUsers(status, search);
  }

  @GetMapping("/{userId}")
  public UserProfile getUser(@PathVariable("userId") UUID userId) {
    return profiles.getById(userId);
  }

  @PatchMapping("/{userId}")
  public UserProfile updateUser(
      @PathVariable("userId") UUID userId,
      @AuthenticationPrincipal Jwt actor,
      @Valid @RequestBody AdminUpdateUserRequest request) {
    return profiles.adminUpdate(userId, actor, request);
  }

  @DeleteMapping("/{userId}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  public void deleteUser(
      @PathVariable("userId") UUID userId,
      @AuthenticationPrincipal Jwt actor) {
    profiles.adminDelete(userId, actor);
  }
}

