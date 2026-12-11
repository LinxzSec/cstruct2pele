#ifndef KERNEL_FS_H
#define KERNEL_FS_H

#include <stdint.h>
#include <stddef.h>
#include <stdbool.h>

#ifdef __cplusplus
extern "C" {
#endif

/* =========================================================================
 * Core VFS & Storage Engine Enumerations
 * ========================================================================= */

typedef enum InodeKind {
    INODE_REGULAR  = 1,
    INODE_DIR      = 2,
    INODE_SYMLINK  = 3,
    INODE_BLOCKDEV = 4,
    INODE_CHARDEV  = 5,
    INODE_FIFO     = 6,
    INODE_SOCKET   = 7
} InodeKind;

typedef enum BioOp {
    BIO_READ    = 0,
    BIO_WRITE   = 1,
    BIO_FLUSH   = 2,
    BIO_DISCARD = 3
} BioOp;

typedef enum TxState {
    TX_RUNNING   = 0,
    TX_LOCKED    = 1,
    TX_COMMITTING = 2,
    TX_COMPLETE  = 3,
    TX_ABORTED   = 4
} TxState;

/* =========================================================================
 * Primitive Value Types & Bitfields
 * ========================================================================= */

typedef struct Timespec {
    int64_t sec;
    uint32_t nsec;
} Timespec;

typedef struct __attribute__((packed)) PermBits {
    uint16_t other_x : 1;
    uint16_t other_w : 1;
    uint16_t other_r : 1;
    uint16_t group_x : 1;
    uint16_t group_w : 1;
    uint16_t group_r : 1;
    uint16_t owner_x : 1;
    uint16_t owner_w : 1;
    uint16_t owner_r : 1;
    uint16_t sticky  : 1;
    uint16_t setgid  : 1;
    uint16_t setuid  : 1;
    uint16_t         : 4;
} PermBits;

typedef struct SpinLock {
    volatile uint32_t locked;
    uint32_t owner_cpu;
} SpinLock;

typedef struct ListHead ListHead, *ListHeadPtr;

struct ListHead {
    ListHeadPtr next, prev;
};

/* =========================================================================
 * Forward Declarations & Pointer Typedefs
 * ========================================================================= */

typedef struct Superblock Superblock, *SuperblockPtr;
typedef struct Inode Inode, *InodePtr;
typedef struct Dentry Dentry, *DentryPtr;
typedef struct OpenFile OpenFile, *OpenFilePtr;
typedef struct PageFrame PageFrame, *PageFramePtr;
typedef struct BlockDevice BlockDevice, *BlockDevicePtr;
typedef struct JournalTx JournalTx, *JournalTxPtr;

/* =========================================================================
 * Extent Tree (On-disk Block Mapping)
 * ========================================================================= */

typedef struct ExtentLeaf {
    uint32_t logical_block;
    uint16_t block_count;
    uint64_t physical_start;
} ExtentLeaf;

typedef struct ExtentNode {
    uint16_t depth;
    uint16_t count;
    struct ExtentNode *parent;
    union {
        struct ExtentNode *children[8];
        ExtentLeaf leaves[8];
    } entries;
} ExtentNode;

/* =========================================================================
 * Page Cache & Block I/O Layer
 * ========================================================================= */

struct PageFrame {
    uint64_t index;
    uint32_t refcount;
    uint32_t dirty : 1;
    uint32_t locked : 1;
    uint32_t uptodate : 1;
    uint32_t writeback : 1;
    uint32_t : 28;
    InodePtr owner;
    PageFramePtr hash_next;
    ListHead lru;
    uint8_t *virtual_addr;
};

typedef struct BioRequest {
    uint64_t sector;
    uint32_t sector_count;
    BioOp op;
    BlockDevicePtr bdev;
    PageFramePtr pages[16];
    uint8_t page_count;
    struct BioRequest *next;
    void (*on_complete)(struct BioRequest *bio, int status);
} BioRequest;

typedef struct BlockDevOps {
    int (*submit_bio)(BlockDevice *bdev, BioRequest *bio);
    int (*flush_cache)(BlockDevice *bdev);
    int (*ioctl)(BlockDevice *bdev, uint32_t cmd, void *arg);
} BlockDevOps;

struct BlockDevice {
    uint32_t dev_id;
    char name[32];
    uint64_t total_sectors;
    uint32_t sector_size;
    SpinLock queue_lock;
    BioRequest *pending_head, *pending_tail;
    const BlockDevOps *ops;
};

/* =========================================================================
 * Journaling Subsystem
 * ========================================================================= */

struct JournalTx {
    uint64_t tx_id;
    TxState state;
    uint32_t credit_count;
    Timespec started_at;
    PageFramePtr dirty_pages;
    JournalTxPtr next;
};

typedef struct Journal {
    uint32_t magic;
    uint64_t head_seq;
    uint64_t tail_seq;
    SpinLock lock;
    BlockDevicePtr log_dev;
    JournalTxPtr active_tx;
    JournalTxPtr committing_tx;
} Journal;

/* =========================================================================
 * VFS Operations VTables (Function Pointers)
 * ========================================================================= */

typedef struct InodeOps {
    DentryPtr (*lookup)(Inode *dir, const char *name);
    int (*create)(Inode *dir, Dentry *dentry, PermBits mode);
    int (*unlink)(Inode *dir, Dentry *dentry);
    int (*truncate)(Inode *inode, uint64_t new_size);
} InodeOps;

typedef struct FileOps {
    int64_t (*read)(OpenFile *file, void *buf, size_t len);
    int64_t (*write)(OpenFile *file, const void *buf, size_t len);
    int (*fsync)(OpenFile *file, bool datasync);
    int (*release)(Inode *inode, OpenFile *file);
} FileOps;

/* =========================================================================
 * Core VFS Structures: Inode, Dentry, OpenFile, Superblock, Mount
 * ========================================================================= */

struct Inode {
    uint64_t ino;
    InodeKind kind;
    PermBits perms;
    uint32_t uid, gid;
    uint64_t size_bytes;
    uint32_t link_count;
    Timespec atime, mtime, ctime;
    SpinLock lock;
    SuperblockPtr sb;
    const InodeOps *i_ops;
    const FileOps *default_fops;
    union {
        ExtentNode *extent_root;
        BlockDevicePtr raw_bdev;
        char inline_symlink[64];
    } storage;
    PageFramePtr page_cache;
    ListHead dirty_list;
};

struct Dentry {
    char name[64];
    uint32_t hash;
    uint32_t refcount;
    InodePtr inode;
    DentryPtr parent;
    DentryPtr first_child, next_sibling;
    SuperblockPtr sb;
};

struct OpenFile {
    uint64_t offset;
    uint32_t flags;
    uint32_t refcount;
    DentryPtr dentry;
    InodePtr inode;
    const FileOps *f_ops;
    void *private_data;
};

struct Superblock {
    uint32_t magic;
    uint32_t block_size;
    uint64_t total_blocks;
    uint64_t free_blocks;
    char volume_label[32];
    SpinLock lock;
    BlockDevicePtr bdev;
    Journal *journal;
    DentryPtr root_dentry;
    ListHead dirty_inodes;
    struct {
        uint64_t reads;
        uint64_t writes;
        uint64_t cache_hits;
        uint64_t cache_misses;
    } stats;
};

typedef struct MountPoint {
    char mount_path[128];
    uint32_t mount_flags;
    SuperblockPtr sb;
    DentryPtr mount_root;
    struct MountPoint *parent_mnt;
    ListHead submounts;
} MountPoint;

#ifdef __cplusplus
}
#endif

#endif /* KERNEL_FS_H */
