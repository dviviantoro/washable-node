#pragma once
/*
 * PZEM-014 / PZEM-016 AC meters on one RS485 line: Modbus-RTU, 9600 8N1.
 * Meter 1 (washer) has Modbus address 1, meter 2 (dryer) has address 2; they are asked in turn.
 * Hardware independent (bytes in, bytes out), so it runs on the controller and in host tests.
 */
#include <stddef.h>
#include <stdint.h>
#include <string.h>

#define PZEM_METERS      2
#define PZEM_BAUD        9600
#define PZEM_PERIOD_MS   500UL     // one meter is asked this often, so each one once a second
#define PZEM_REPLY_MS    300UL     // no complete answer by then: this poll failed
#define PZEM_LOST_AFTER  3         // failed polls in a row before a meter counts as not answering
#define PZEM_ANY_ADDR    0xF8      // answered by whatever meter is connected: only for a line with ONE meter

struct PzemReading {
  uint16_t decivolts;              // 0.1 V
  uint32_t milliamps;
  uint32_t deciwatts;              // 0.1 W
  uint32_t wattHours;              // counted by the meter itself, it keeps the total
  uint16_t decihertz;              // 0.1 Hz
  uint16_t powerFactor;            // 0.01
};

namespace pzem {

inline uint16_t crc16(const uint8_t *d, size_t n) {
  uint16_t c = 0xFFFF;
  while (n--) {
    c ^= *d++;
    for (uint8_t i = 0; i < 8; i++) c = (c & 1) ? (uint16_t)((c >> 1) ^ 0xA001) : (uint16_t)(c >> 1);
  }
  return c;
}

// address, function, register, value (or register count), CRC low byte first
inline void request(uint8_t out[8], uint8_t addr, uint8_t function, uint16_t reg, uint16_t value) {
  out[0] = addr;
  out[1] = function;
  out[2] = (uint8_t)(reg >> 8);
  out[3] = (uint8_t)reg;
  out[4] = (uint8_t)(value >> 8);
  out[5] = (uint8_t)value;
  uint16_t c = crc16(out, 6);
  out[6] = (uint8_t)c;
  out[7] = (uint8_t)(c >> 8);
}

}  // namespace pzem

class PzemBus {
 public:
  // write: send bytes to the line; read: next received byte or -1
  PzemBus(void (*write)(const uint8_t *, size_t), int (*read)()) : write_(write), read_(read) {
    for (uint8_t i = 0; i < PZEM_METERS; i++) misses_[i] = PZEM_LOST_AFTER;
  }

  // call often (every loop iteration); never blocks
  void tick(uint32_t now) {
    int c;
    while ((c = read_()) >= 0)
      if (waiting_) feed((uint8_t)c);                          // bytes nobody asked for are dropped
    if (waiting_) {
      if (now - sentAt_ < PZEM_REPLY_MS) return;
      waiting_ = false;
      if (misses_[cur_] < PZEM_LOST_AFTER) misses_[cur_]++;
      cur_ = (uint8_t)((cur_ + 1) % PZEM_METERS);
    }
    if ((int32_t)(now - dueAt_) < 0) return;
    dueAt_ = now + PZEM_PERIOD_MS;

    uint8_t frame[8];
    if (newAddr_) {                                            // write holding register 2 = Modbus address
      pzem::request(frame, PZEM_ANY_ADDR, 0x06, 0x0002, newAddr_);
      newAddr_ = 0;
      for (uint8_t i = 0; i < PZEM_METERS; i++) misses_[i] = PZEM_LOST_AFTER;   // read both again from scratch
      write_(frame, sizeof frame);                             // the meter's echo is not needed: the next reads show the result
      return;
    }
    pzem::request(frame, (uint8_t)(cur_ + 1), 0x04, 0x0000, 10);   // read input registers 0..9
    len_ = 0;
    waiting_ = true;
    sentAt_ = now;
    write_(frame, sizeof frame);
  }

  bool live(uint8_t i) const { return i < PZEM_METERS && misses_[i] < PZEM_LOST_AFTER; }
  bool reading(uint8_t i, PzemReading *out) const {
    if (!live(i)) return false;
    *out = readings_[i];
    return true;
  }
  void setAddress(uint8_t addr) { newAddr_ = addr; }           // sent at the next poll

 private:
  void (*write_)(const uint8_t *, size_t);
  int (*read_)();
  PzemReading readings_[PZEM_METERS] = {};
  uint8_t misses_[PZEM_METERS];
  uint8_t rx_[25];                                             // address, 0x04, 20, 10 registers, CRC
  uint8_t len_ = 0, cur_ = 0, newAddr_ = 0;
  bool waiting_ = false;
  uint32_t sentAt_ = 0, dueAt_ = 0;

  // could the bytes held so far still be the answer of the meter that was asked?
  bool plausible() const {
    if (rx_[0] != cur_ + 1) return false;
    if (len_ > 1 && rx_[1] != 0x04) return false;
    if (len_ > 2 && rx_[2] != 20) return false;
    if (len_ < sizeof rx_) return true;
    return pzem::crc16(rx_, sizeof rx_ - 2) == (uint16_t)(rx_[23] | (rx_[24] << 8));
  }
  uint16_t reg(uint8_t n) const { return (uint16_t)((rx_[3 + 2 * n] << 8) | rx_[4 + 2 * n]); }
  uint32_t reg32(uint8_t low) const { return reg(low) | ((uint32_t)reg((uint8_t)(low + 1)) << 16); }   // low word first

  void feed(uint8_t b) {
    rx_[len_++] = b;
    while (len_ && !plausible()) memmove(rx_, rx_ + 1, --len_);   // skips noise and an echo of our own request
    if (len_ < sizeof rx_) return;
    PzemReading &r = readings_[cur_];
    r.decivolts = reg(0);
    r.milliamps = reg32(1);
    r.deciwatts = reg32(3);
    r.wattHours = reg32(5);
    r.decihertz = reg(7);
    r.powerFactor = reg(8);
    misses_[cur_] = 0;
    waiting_ = false;
    cur_ = (uint8_t)((cur_ + 1) % PZEM_METERS);
  }
};
