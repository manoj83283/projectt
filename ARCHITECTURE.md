# EventEase Architecture

## Applications

- `eventease_customer`: Flutter customer application.
- `eventease_provider`: Flutter provider application.
- `eventease_admin`: Flutter web-capable administration application.
- `mobile_app_backend`: Express REST API and Socket.IO server backed by MongoDB/Mongoose.

All applications use the backend as the business-logic authority. MongoDB is shared by all REST and real-time operations.

## Runtime flow

1. Flutter applications authenticate with JWT access and refresh tokens.
2. REST requests use the Bearer token and `/api` route mounts.
3. Socket.IO uses the access token during its handshake and maintains room subscriptions.
4. Bookings, users, providers, services, chats, negotiations, notifications and reviews are stored in MongoDB.
5. Booking changes are emitted through Socket.IO and persisted notification records.

## Core domains

### Identity

- `User` supports `user`, `customer`, `provider`, and `admin` roles.
- `protect` validates access tokens and loads the current user.
- Route-specific role middleware authorizes customers and providers.

### Marketplace

- `Service` is associated with a provider.
- `Category` organizes discoverable services.
- `Booking` owns the customer, provider, service, schedule, price, status, OTP and chat state.
- `Review` is linked to a completed booking and customer.

### Communication

- `Message` is persisted for booking and negotiation rooms.
- Booking room identity is `booking:<bookingId>`.
- Negotiation room identity is `negotiation:<conversationId>`.
- REST is authoritative for message persistence.
- Socket.IO delivers `newMessage`, read receipts, typing and booking lifecycle events.
- `Negotiation` persists participants, service context, offer rounds and final locked price.

### Booking lifecycle

The backend owns status transitions. The service OTP is generated at booking creation, hashed for verification, exposed only to the customer after the provider arrives, expires after 24 hours, is attempt-limited and is consumed after successful verification.

## Storage

Uploads use Multer disk storage under `/uploads` with MIME allowlisting and size limits. The implementation is suitable for local/single-instance deployments; production should use object storage with signed URLs and lifecycle policies.

## Important production limitations

- MongoDB transactions require a replica set.
- Socket.IO rooms are in-memory and require sticky sessions or a shared adapter for horizontal scaling.
- Push notification delivery depends on Firebase credentials and token registration.
- SMS/email delivery is not configured unless the deployment supplies its provider credentials.
- Production payment settlement and commission accounting require verification against the selected payment provider.
- Upload access controls and object-storage ACLs must be completed before public deployment.
