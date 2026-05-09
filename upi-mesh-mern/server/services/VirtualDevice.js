/**
 * A simulated phone in the mesh. Holds packets it has seen.
 *
 * In the real system, this state would be on a physical Android device,
 * with packets exchanged via BLE GATT characteristics.
 */
class VirtualDevice {
  constructor(deviceId, hasInternet) {
    this.deviceId = deviceId;
    this._hasInternet = hasInternet;
    this.heldPackets = new Map(); // packetId -> packet
  }

  hasInternet() {
    return this._hasInternet;
  }

  hold(packet) {
    if (!this.heldPackets.has(packet.packetId)) {
      this.heldPackets.set(packet.packetId, packet);
    }
  }

  getHeldPackets() {
    return Array.from(this.heldPackets.values());
  }

  holds(packetId) {
    return this.heldPackets.has(packetId);
  }

  packetCount() {
    return this.heldPackets.size;
  }

  clear() {
    this.heldPackets.clear();
  }
}

module.exports = VirtualDevice;
