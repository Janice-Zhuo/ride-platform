CREATE DATABASE ride_core CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE DATABASE ride_operations CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;

CREATE TABLE ride_operations.user_account (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    email VARCHAR(254) NOT NULL,
    display_name VARCHAR(64) NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    UNIQUE KEY uq_email (email)
);

CREATE TABLE ride_operations.service_city (
    city_code VARCHAR(12) PRIMARY KEY,
    city_name VARCHAR(64) NOT NULL,
    enabled BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE ride_operations.vehicle (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    city_code VARCHAR(12) NOT NULL,
    plate_no VARCHAR(16) NOT NULL,
    passenger_seats SMALLINT NOT NULL CHECK (passenger_seats > 0),
    UNIQUE KEY uq_plate (plate_no),
    FOREIGN KEY (city_code) REFERENCES ride_operations.service_city (city_code)
);

CREATE TABLE ride_operations.driver_profile (
    account_id BIGINT PRIMARY KEY,
    city_code VARCHAR(12) NOT NULL,
    vehicle_id BIGINT NULL,
    review_status VARCHAR(16) NOT NULL,
    UNIQUE KEY uq_driver_vehicle (vehicle_id),
    FOREIGN KEY (account_id) REFERENCES ride_operations.user_account (id),
    FOREIGN KEY (city_code) REFERENCES ride_operations.service_city (city_code),
    FOREIGN KEY (vehicle_id) REFERENCES ride_operations.vehicle (id)
);

CREATE TABLE ride_core.ride_trip (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    driver_id BIGINT NOT NULL,
    vehicle_id BIGINT NOT NULL,
    city_code VARCHAR(12) NOT NULL,
    mode VARCHAR(16) NOT NULL,
    version BIGINT NOT NULL DEFAULT 0
);

CREATE TABLE ride_core.ride_order (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    passenger_id BIGINT NOT NULL,
    request_id VARCHAR(64) NOT NULL,
    trip_id BIGINT NULL,
    city_code VARCHAR(12) NOT NULL,
    mode VARCHAR(16) NOT NULL,
    status VARCHAR(32) NOT NULL,
    fare_fen BIGINT NOT NULL CHECK (fare_fen >= 0),
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    UNIQUE KEY uq_trip_order (trip_id, id),
    UNIQUE KEY uq_passenger_request (passenger_id, request_id),
    FOREIGN KEY (trip_id) REFERENCES ride_core.ride_trip (id)
);

CREATE TABLE ride_core.trip_stop (
    trip_id BIGINT NOT NULL,
    stop_sequence INT NOT NULL,
    order_id BIGINT NOT NULL,
    stop_kind VARCHAR(16) NOT NULL,
    latitude DECIMAL(9,6) NOT NULL,
    longitude DECIMAL(9,6) NOT NULL,
    confirmed_at DATETIME(3) NULL,
    PRIMARY KEY (trip_id, stop_sequence),
    UNIQUE KEY uq_order_stop (order_id, stop_kind),
    FOREIGN KEY (trip_id, order_id) REFERENCES ride_core.ride_order (trip_id, id)
);

CREATE TABLE ride_core.wallet (
    account_id BIGINT PRIMARY KEY,
    balance_fen BIGINT NOT NULL DEFAULT 0 CHECK (balance_fen >= 0)
);

CREATE TABLE ride_core.ledger_operation (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    actor_id BIGINT NOT NULL,
    request_id VARCHAR(64) NOT NULL,
    kind VARCHAR(16) NOT NULL,
    reason VARCHAR(255) NULL,
    order_id BIGINT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    UNIQUE KEY uq_actor_operation (actor_id, kind, request_id),
    FOREIGN KEY (order_id) REFERENCES ride_core.ride_order (id)
);

CREATE TABLE ride_core.ledger_entry (
    operation_id BIGINT NOT NULL,
    line_no INT NOT NULL,
    account_id BIGINT NOT NULL,
    delta_fen BIGINT NOT NULL CHECK (delta_fen <> 0),
    PRIMARY KEY (operation_id, line_no),
    INDEX ix_account (account_id, operation_id),
    FOREIGN KEY (operation_id) REFERENCES ride_core.ledger_operation (id),
    FOREIGN KEY (account_id) REFERENCES ride_core.wallet (account_id)
);
