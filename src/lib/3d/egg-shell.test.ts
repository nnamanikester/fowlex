import { MeshBasicMaterial, MeshStandardMaterial } from "three";
import { describe, expect, it } from "vitest";

import { shellMaterial, shellUniforms } from "./egg-shell";

const chunks = (vertex: string, fragment: string) => ({ vertexShader: vertex, fragmentShader: fragment, uniforms: {} });

describe("the egg's shell", () => {
  it("keeps the loaded material's colours and adds the crack, wrap and rim to its shader", () => {
    const source = new MeshStandardMaterial({ name: "EggShell", roughness: 0.55, vertexColors: true });
    const u = shellUniforms();
    const m = shellMaterial(source, u);
    expect(m).not.toBe(source);
    expect(m.name).toBe("EggShell");
    expect(m.vertexColors).toBe(true);
    const shader = chunks(
      "#include <common>\n#include <begin_vertex>",
      "#include <common>\n#include <clipping_planes_fragment>\n#include <color_fragment>\n#include <emissivemap_fragment>",
    );
    m.onBeforeCompile(shader as never, undefined as never);
    expect(shader.vertexShader).toContain("attribute float _crackt;");
    expect(shader.vertexShader).toContain("vCrackT = _crackt;");
    expect(shader.fragmentShader).toContain("if (vCrackT >= 0.0 && vCrackT > uCrack) discard;");
    expect(shader.fragmentShader).toContain("pow(1.0 - facing, 3.0) * uRim * outside");
    expect(shader.fragmentShader).toContain("float outside = step(-1.5, vCrackT) * step(vCrackT, -0.5);");
    expect(shader.fragmentShader).not.toContain("#include <clipping_planes_fragment>\n#include");
    expect(shader.fragmentShader).toContain("diffuseColor.rgb *= 1.0 - uSpeck * dot1");
    expect(shader.vertexShader).toContain("vSpeck = (modelMatrix * vec4(position, 1.0)).xyz;");
    expect((shader.uniforms as Record<string, unknown>).uCrack).toBe(u.uCrack);
    expect(m.customProgramCacheKey()).toBe("egg-shell");
  });

  it("starts with no cracks showing, and a warm rim strong enough to bloom", () => {
    const u = shellUniforms();
    expect(u.uCrack.value).toBe(0);
    expect(u.uRim.value).toBeGreaterThan(1);
    expect(u.uRimColor.value.r).toBeGreaterThan(u.uRimColor.value.b);
  });

  it("makes a standard material from anything else", () => {
    const m = shellMaterial(new MeshBasicMaterial(), shellUniforms());
    expect(m).toBeInstanceOf(MeshStandardMaterial);
    expect(m.vertexColors).toBe(true);
  });
});
