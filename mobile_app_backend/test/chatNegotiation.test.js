import test from "node:test";
import assert from "node:assert/strict";

import Message from "../models/Message.js";
import Booking from "../models/Booking.js";
import Negotiation from "../models/Negotiation.js";
import Review from "../models/Review.js";

test("chat messages support booking and negotiation rooms", () => {
  assert.equal(Message.schema.path("bookingId").options.default, null);
  assert.equal(Message.schema.path("negotiationMode").instance, "Boolean");
  assert.equal(Message.schema.path("negotiationKind").instance, "String");
  assert.equal(Message.schema.path("offerAmount").instance, "Number");
  assert.equal(Message.schema.path("clientMessageId").instance, "String");
});

test("bookings persist negotiated price lock and OTP expiry", () => {
  assert.equal(Booking.schema.path("negotiatedAmount").instance, "Number");
  assert.equal(Booking.schema.path("negotiationLocked").instance, "Boolean");
  assert.equal(Booking.schema.path("negotiationRoomId").instance, "String");
  assert.equal(Booking.schema.path("serviceOtpExpiresAt").instance, "Date");
});

test("negotiation model persists participants and final locked amount", () => {
  assert.equal(Negotiation.schema.path("roomId").instance, "String");
  assert.equal(Negotiation.schema.path("customer").instance, "ObjectId");
  assert.equal(Negotiation.schema.path("provider").instance, "ObjectId");
  assert.equal(Negotiation.schema.path("status").instance, "String");
  assert.equal(Negotiation.schema.path("finalAmount").instance, "Number");
  assert.equal(Negotiation.schema.path("lockedAt").instance, "Date");
});

test("review model is tied to booking, customer and service", () => {
  assert.equal(Review.schema.path("bookingId").instance, "ObjectId");
  assert.equal(Review.schema.path("serviceId").instance, "ObjectId");
  assert.equal(Review.schema.path("userId").instance, "ObjectId");
  assert.equal(Review.schema.path("rating").instance, "Number");
});
