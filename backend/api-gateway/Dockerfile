FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /workspace
ARG GIT_SHA=unknown
COPY backend/pom.xml backend/pom.xml
COPY backend/libs/zentro-security-starter/pom.xml backend/libs/zentro-security-starter/pom.xml
COPY backend/api-gateway/pom.xml backend/api-gateway/pom.xml
COPY backend/identity-partner-service/pom.xml backend/identity-partner-service/pom.xml
COPY backend/parcel-pricing-service/pom.xml backend/parcel-pricing-service/pom.xml
COPY backend/dispatch-courier-service/pom.xml backend/dispatch-courier-service/pom.xml
COPY backend/tracking-reporting-service/pom.xml backend/tracking-reporting-service/pom.xml
COPY backend/notification-integration-service/pom.xml backend/notification-integration-service/pom.xml
COPY backend/ backend/
COPY contracts/ contracts/
RUN --mount=type=cache,target=/root/.m2 mvn -B -q -Dbuild.revision="$GIT_SHA" -Dmaven.wagon.http.retryHandler.count=5 -f backend/pom.xml -pl api-gateway -am package -DskipTests && JAR_FILE="$(find backend/api-gateway/target -maxdepth 1 -type f -name '*.jar' ! -name '*-sources.jar' | head -n 1)" && test -n "$JAR_FILE" && cp "$JAR_FILE" /workspace/app.jar

FROM eclipse-temurin:21-jre@sha256:d77e090ae1f6970c047b443c6f0a6c1358b0426d44432bb5a7753408cd43de0d
ARG GIT_SHA=unknown
ARG APP_VERSION=unknown
LABEL org.opencontainers.image.source="https://github.com/pirathee587/Zentro" org.opencontainers.image.revision="${GIT_SHA}" org.opencontainers.image.version="${APP_VERSION}"
WORKDIR /app
RUN useradd --system --uid 10001 --create-home gateway
COPY --from=build /workspace/app.jar app.jar
USER 10001
EXPOSE 8080
ENTRYPOINT ["java", "-jar", "/app/app.jar"]
