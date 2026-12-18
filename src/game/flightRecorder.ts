import { FastBoatDriftCar } from '../physics/fastBoatPhysics';
import { ControlInput } from '../physics/types';

export interface TelemetryFrame {
  t: number;
  // Raw player input
  thr: number;
  brk: number;
  strRaw: number;
  hb: number;
  clt: number;
  // Steering chain
  strFilt: number;
  strEff: number;
  wheelFLDeg: number;
  // Car pose & velocity
  x: number;
  z: number;
  latOff: number;
  speedKmh: number;
  vFwd: number;
  vRight: number;
  yawDeg: number;
  velDirDeg: number;
  driftDeg: number;
  yawRateDeg: number;
  // Forces & G
  latG: number;
  longG: number;
  rpm: number;
  gear: number;
  // Tire forces & slips (FL, RL, RR)
  flFz: number;
  rlFz: number;
  flFy: number;
  rlFy: number;
  rlFx: number;
  flSlipDeg: number;
  rlSlipDeg: number;
  rlKappa: number;
  section: string;
  assist: string;
}

/**
 * 20Hz Flight Data Recorder that logs real keyboard/gamepad inputs + full physics state
 * to the Vite dev server (logs/drive_telemetry.jsonl) for exact driving-feel diagnostics.
 */
export class FlightRecorder {
  private buffer: TelemetryFrame[] = [];
  private sampleAccum = 0;
  private flushAccum = 0;
  private elapsed = 0;

  public reset() {
    this.buffer = [];
    this.sampleAccum = 0;
    this.flushAccum = 0;
    this.elapsed = 0;
    if (!import.meta.env.DEV) return;
    fetch('/api/telemetry/clear', { method: 'POST' }).catch(() => {});
  }

  public record(dt: number, input: ControlInput, car: FastBoatDriftCar) {
    if (!import.meta.env.DEV) return;
    this.elapsed += dt;
    this.sampleAccum += dt;
    this.flushAccum += dt;

    if (this.sampleAccum >= 0.05) {
      this.sampleAccum = 0;
      const fwdX = -Math.sin(car.yaw);
      const fwdZ = -Math.cos(car.yaw);
      const rightX = Math.cos(car.yaw);
      const rightZ = -Math.sin(car.yaw);
      const vFwd = car.vx * fwdX + car.vz * fwdZ;
      const vRight = car.vx * rightX + car.vz * rightZ;
      const speedMs = Math.hypot(car.vx, car.vz);
      const velYaw = speedMs > 0.5 ? Math.atan2(-car.vx, -car.vz) : car.yaw;

      const r = (n: number, d = 2) => Number(n.toFixed(d));
      const deg = (rad: number) => r((rad * 180) / Math.PI, 1);

      const fl = car.wheels[0];
      const rl = car.wheels[2];

      this.buffer.push({
        t: r(this.elapsed, 2),
        thr: r(input.throttle, 2),
        brk: r(input.brake, 2),
        strRaw: r(input.steer, 2),
        hb: r(input.handbrake, 2),
        clt: r(input.clutch, 2),
        strFilt: r(car.steerInputFiltered, 2),
        strEff: r(car.effectiveSteer, 2),
        wheelFLDeg: deg(fl.steerAngle),
        x: r(car.x, 2),
        z: r(car.z, 2),
        latOff: r(car.trackProj.lateralOffset, 2),
        speedKmh: r(speedMs * 3.6, 1),
        vFwd: r(vFwd, 2),
        vRight: r(vRight, 2),
        yawDeg: deg(car.yaw),
        velDirDeg: deg(velYaw),
        driftDeg: r(car.driftAngleDeg, 1),
        yawRateDeg: deg(car.yawRate),
        latG: r(car.latG, 2),
        longG: r(car.longG, 2),
        rpm: Math.round(car.rpm),
        gear: car.gear,
        flFz: Math.round(fl.loadFz),
        rlFz: Math.round(rl.loadFz),
        flFy: Math.round(fl.fy),
        rlFy: Math.round(rl.fy),
        rlFx: Math.round(rl.fx),
        flSlipDeg: deg(fl.slipAngle),
        rlSlipDeg: deg(rl.slipAngle),
        rlKappa: r(rl.slipRatio, 2),
        section: car.trackProj.section,
        assist: car.assistMode,
      });
    }

    if (this.flushAccum >= 1.0 && this.buffer.length > 0) {
      this.flush();
    }
  }

  public flush() {
    if (this.buffer.length === 0) return;
    this.flushAccum = 0;
    const payload = this.buffer.map((f) => JSON.stringify(f)).join('\n') + '\n';
    this.buffer = [];
    fetch('/api/telemetry', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: payload,
      keepalive: true,
    }).catch(() => {});
  }
}
