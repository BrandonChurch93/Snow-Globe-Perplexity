/**
 * three asks the shader compiler what it said of a program at the program's first use and writes it to the console. A
 * visitor's page does not ask (src/core/gl.ts). A tool that draws from a live route and reads the console keeps the
 * question by a mark of its own, set on the window before any script of the page runs: src/main.ts reads it there, and
 * no address carries it.
 */
export const keepShaderCheck = (page) =>
  page.addInitScript(() => {
    window.shaderCheck = true
  })

/**
 * For the proof alone (tools/shadercheck.mjs): the first fragment shader three hands to the compiler on the page is given
 * a line that is no shader, and the page says which program it was in `window.brokenShader`.
 */
export const breakOneShader = (page) =>
  page.addInitScript(() => {
    const source = WebGL2RenderingContext.prototype.shaderSource
    let done = false
    WebGL2RenderingContext.prototype.shaderSource = function (shader, text) {
      const hit = !done && /#define SHADER_NAME /.test(text) && this.getShaderParameter(shader, this.SHADER_TYPE) === this.FRAGMENT_SHADER
      if (hit) {
        done = true
        window.brokenShader = (/#define SHADER_NAME (\S*)/.exec(text) ?? [])[1] || 'a program without a name'
      }
      return source.call(this, shader, hit ? `${text}\nthis line is no shader;\n` : text)
    }
  })
