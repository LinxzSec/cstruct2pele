#ifndef NETWORK_H
#define NETWORK_H

#include <stdint.h>
#include <stddef.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef enum PacketType {
    PKT_DATA = 0,
    PKT_ACK  = 1,
    PKT_PING = 2,
    PKT_ERR  = 0xFF
} PacketType;

typedef struct IPv4Addr {
    uint8_t octets[4];
} IPv4Addr;

typedef struct Endpoint {
    IPv4Addr addr;
    uint16_t port;
} Endpoint;

typedef struct __attribute__((packed)) PacketHeader {
    uint32_t version : 4;
    uint32_t ihl     : 4;
    uint32_t flags   : 3;
    uint32_t         : 5; /* reserved padding */
    uint16_t length;
    PacketType type;
} PacketHeader;

typedef struct Packet Packet, *PacketPtr;

struct Packet {
    PacketHeader header;
    Endpoint src, dst;
    union {
        struct {
            uint32_t seq;
            uint32_t ack;
        } control;
        uint8_t raw[64];
    } body;
    PacketPtr next;
    struct Packet *prev;
    uint8_t trailing[];
};

typedef struct Connection Connection;

typedef struct ConnectionOps {
    int (*on_recv)(Connection *conn, const Packet *pkt);
    void (*on_close)(Connection *conn, int reason);
    int (*filters[4])(const PacketHeader *hdr);
} ConnectionOps;

struct Connection {
    uint64_t id;
    Endpoint peer;
    const ConnectionOps *ops;
    Packet *rx_head, *tx_head;
    void *user_data;
};

#ifdef __cplusplus
}
#endif

#endif /* NETWORK_H */
