package com.zentro.e2e;

import java.io.IOException;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicBoolean;
import okhttp3.mockwebserver.Dispatcher;
import okhttp3.mockwebserver.MockResponse;
import okhttp3.mockwebserver.MockWebServer;
import okhttp3.mockwebserver.RecordedRequest;

/** Loopback-only Supabase HTTP contract fixture. No cloud storage credentials are accepted. */
final class PrivatePhotoStorageFixture implements AutoCloseable {
  private static final String OBJECT = "/storage/v1/object/";
  private final MockWebServer server = new MockWebServer();
  private final String key = UUID.randomUUID().toString();
  private final String signedToken = UUID.randomUUID().toString();
  private final ConcurrentHashMap<String, byte[]> objects = new ConcurrentHashMap<>();
  private final AtomicBoolean failNextUpload = new AtomicBoolean(true);
  private final AtomicBoolean loseUploadResponse = new AtomicBoolean();

  PrivatePhotoStorageFixture() throws IOException {
    server.setDispatcher(new Dispatcher() {
      @Override public MockResponse dispatch(RecordedRequest request) {
        var url = request.getRequestUrl();
        if (url == null || !url.encodedPath().startsWith(OBJECT)) return response(404);
        String path = url.encodedPath().substring(OBJECT.length());
        if ("GET".equals(request.getMethod()) && path.startsWith("sign/")
            && signedToken.equals(url.queryParameter("token"))) {
          var content = objects.get(path.substring(5));
          return content == null ? response(404) : response(200).setBody(new okio.Buffer().write(content));
        }
        if (!("Bearer " + key).equals(request.getHeader("Authorization"))
            || !key.equals(request.getHeader("apikey"))) return response(401);
        if ("GET".equals(request.getMethod()) && path.startsWith("authenticated/")) {
          var content = objects.get(path.substring("authenticated/".length()));
          return content == null ? response(404) : response(200).setBody(new okio.Buffer().write(content));
        }
        if (!"POST".equals(request.getMethod())) return response(405);
        if (path.startsWith("sign/")) {
          if (!objects.containsKey(path.substring(5))) return response(404);
          return response(200).addHeader("Content-Type","application/json")
              .setBody("{\"signedURL\":\"/object/" + path + "?token=" + signedToken + "\"}");
        }
        if (failNextUpload.getAndSet(false)) return response(503);
        if (objects.putIfAbsent(path, request.getBody().readByteArray()) != null) return response(409);
        return response(loseUploadResponse.getAndSet(false) ? 503 : 201);
      }
    });
    server.start(java.net.InetAddress.getByName("127.0.0.1"), 0);
  }

  private static MockResponse response(int status) { return new MockResponse().setResponseCode(status); }
  String origin() { return "http://127.0.0.1:" + server.getPort(); }
  void loseNextUploadResponse() { loseUploadResponse.set(true); }
  String key() { return key; }
  @Override public void close() throws IOException { server.shutdown(); }
}
