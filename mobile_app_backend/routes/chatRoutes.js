import express from "express";

import {
  getMessages,
  getRoomMessages,
  getUnreadMessageCount,
  getUserRooms,
  markMessageAsRead,
  markRoomMessagesAsRead,
  sendMessage,
  sendRoomMessage,
  openNegotiation,
  getNegotiations,
  createNegotiationOffer,
  respondToNegotiationOffer,
  getNegotiation,
  proposeNegotiationSchedule,
  respondToNegotiationSchedule,
} from "../controllers/chatController.js";

import {
  protect,
} from "../middleware/authMiddleware.js";

const router = express.Router();

// =====================================================
// EVENTEASE COMMON CHAT API
//
// This router is shared by:
//
// Customer application
// Provider application
//
// Expected mount:
//
// app.use("/api/chat", chatRoutes);
//
// IMPORTANT:
//
// Customer and Provider must use the SAME endpoints.
//
// Do NOT create or use:
//
// /api/provider/chat/send
//
// Do NOT split sending between:
//
// Customer -> /api/chat/room
// Provider -> /api/chat/send
//
// FINAL MESSAGE SEND:
//
// POST /api/chat/room
// =====================================================

// =====================================================
// CHAT ROOMS
// =====================================================

// -----------------------------------------------------
// GET /api/chat/rooms
//
// Returns all conversations visible to authenticated
// Customer or Provider.
//
// May contain:
//
// booking:<bookingId>
// negotiation:<conversationId>
// -----------------------------------------------------

router.get(
  "/rooms",
  protect,
  getUserRooms
);

// -----------------------------------------------------
// GET /api/chat/unread-count
// -----------------------------------------------------

router.get(
  "/unread-count",
  protect,
  getUnreadMessageCount
);

// =====================================================
// NEGOTIATION
// =====================================================

// -----------------------------------------------------
// POST /api/chat/negotiation
//
// Creates or finds a PRE-BOOKING negotiation room.
//
// Expected body:
//
// {
//   serviceId,
//   providerId,
//   topic,
//   bookingDate?,        // optional
//   bookingTime?         // optional
// }
//
// IMPORTANT:
//
// bookingId is NOT required.
//
// Negotiation exists before an Order/Booking exists.
// -----------------------------------------------------

router.post(
  "/negotiation",
  protect,
  openNegotiation
);

// -----------------------------------------------------
// GET /api/chat/negotiations
//
// Returns negotiation conversations available to the
// authenticated user.
//
// Customer:
//
// conversations started by Customer.
//
// Provider:
//
// incoming conversations from Customers.
// -----------------------------------------------------

router.get(
  "/negotiations",
  protect,
  getNegotiations
);

router.get(
  "/negotiation/:roomId",
  protect,
  getNegotiation
);

router.post(
  "/negotiation/:roomId/offers",
  protect,
  createNegotiationOffer
);

router.post(
  "/negotiation/:roomId/offers/:offerId/respond",
  protect,
  respondToNegotiationOffer
);

router.post(
  "/negotiation/:roomId/schedule",
  protect,
  proposeNegotiationSchedule
);

router.post(
  "/negotiation/:roomId/schedule/:proposalId/respond",
  protect,
  respondToNegotiationSchedule
);

// =====================================================
// COMMON ROOM MESSAGE SEND
// =====================================================

// -----------------------------------------------------
// POST /api/chat/room
//
// THIS IS THE COMMON MESSAGE-SEND ENDPOINT.
//
// Used by:
//
// Customer -> Provider
// Provider -> Customer
//
// Used for:
//
// Booking Chat
// Negotiation Chat
//
// Expected common body:
//
// {
//   roomId,
//   receiverId,
//   message,
//
//   bookingId?,         // Booking Chat
//   serviceId?,         // negotiation/service context
//   negotiationMode?    // true for negotiation
// }
//
// Example Booking Chat:
//
// {
//   "roomId": "booking:6afc2b5a4d44120fea00d917",
//   "receiverId": "6a0ed202508ea0e994323191",
//   "message": "I am on the way.",
//   "bookingId": "6afc2b5a4d44120fea00d917",
//   "serviceId": "6a123...",
//   "negotiationMode": false
// }
//
// Example Negotiation:
//
// {
//   "roomId": "negotiation:6afe123...",
//   "receiverId": "6a0ed202508ea0e994323191",
//   "message": "I can offer this package for ₹60000.",
//   "serviceId": "6a123...",
//   "negotiationMode": true
// }
//
// IMPORTANT:
//
// roomId and receiverId are NOT interchangeable.
//
// roomId
//     Conversation identifier.
//
// receiverId
//     Actual MongoDB user ID of the other participant.
// -----------------------------------------------------

router.post(
  "/room",
  protect,
  sendRoomMessage
);

// =====================================================
// GET ROOM MESSAGES
// =====================================================

// -----------------------------------------------------
// GET /api/chat/room/:roomId
//
// Used to fetch messages from either:
//
// booking:<bookingId>
//
// or:
//
// negotiation:<conversationId>
// -----------------------------------------------------

router.get(
  "/room/:roomId",
  protect,
  getRoomMessages
);

// =====================================================
// MARK ROOM AS READ
// =====================================================

// -----------------------------------------------------
// PATCH /api/chat/room/:roomId/read
// -----------------------------------------------------

router.patch(
  "/room/:roomId/read",
  protect,
  markRoomMessagesAsRead
);

// -----------------------------------------------------
// PUT /api/chat/room/:roomId/read
//
// Compatibility route for older Flutter clients.
// -----------------------------------------------------

router.put(
  "/room/:roomId/read",
  protect,
  markRoomMessagesAsRead
);

// =====================================================
// MESSAGE READ RECEIPT
// =====================================================

// -----------------------------------------------------
// PATCH /api/chat/read/:messageId
// -----------------------------------------------------

router.patch(
  "/read/:messageId",
  protect,
  markMessageAsRead
);

// -----------------------------------------------------
// PUT /api/chat/read/:messageId
//
// Compatibility route.
// -----------------------------------------------------

router.put(
  "/read/:messageId",
  protect,
  markMessageAsRead
);

// =====================================================
// MESSAGE HISTORY COMPATIBILITY
// =====================================================

// -----------------------------------------------------
// GET /api/chat/:roomId/messages
//
// Compatibility endpoint for existing Customer and
// Provider Flutter code.
//
// New code should prefer:
//
// GET /api/chat/room/:roomId
// -----------------------------------------------------

router.get(
  "/:roomId/messages",
  protect,
  getRoomMessages
);

// -----------------------------------------------------
// POST /api/chat/:roomId/messages
//
// Legacy compatibility endpoint.
//
// This still delegates to the SAME sendRoomMessage
// controller used by POST /api/chat/room.
//
// The room ID from the URL is copied into req.body.
// -----------------------------------------------------

router.post(
  "/:roomId/messages",
  protect,
  (req, res, next) => {
    req.body = {
      ...(req.body || {}),

      roomId:
        req.params.roomId,

      chatRoomId:
        req.params.roomId,
    };

    return next();
  },
  sendRoomMessage
);

// =====================================================
// ROOM READ COMPATIBILITY
// =====================================================

// -----------------------------------------------------
// PATCH /api/chat/:roomId/read
// -----------------------------------------------------

router.patch(
  "/:roomId/read",
  protect,
  markRoomMessagesAsRead
);

// -----------------------------------------------------
// PUT /api/chat/:roomId/read
// -----------------------------------------------------

router.put(
  "/:roomId/read",
  protect,
  markRoomMessagesAsRead
);

// =====================================================
// LEGACY DIRECT CHAT
//
// Keep these LAST.
//
// Express route order matters because /:userId is
// generic and must not intercept:
//
// /rooms
// /negotiations
// /negotiation
// /unread-count
// /room/...
// /read/...
// =====================================================

// -----------------------------------------------------
// POST /api/chat
//
// Legacy direct user-to-user send.
//
// Do NOT use this for the new EventEase room architecture.
//
// New Customer and Provider message sending should use:
//
// POST /api/chat/room
// -----------------------------------------------------

router.post(
  "/",
  protect,
  sendMessage
);

// -----------------------------------------------------
// GET /api/chat/:userId
//
// Legacy direct conversation lookup.
//
// Keep last because this is a generic parameter route.
// -----------------------------------------------------

router.get(
  "/:userId",
  protect,
  getMessages
);

export default router;