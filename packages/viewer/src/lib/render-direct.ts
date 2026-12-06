import type { Camera, Scene } from 'three'
import { OVERLAY_LAYER } from './layers'

type DirectRenderer = {
  autoClear: boolean
  render(scene: Scene, camera: Camera): unknown
  clearDepth(): unknown
  contextNode?: unknown
}

/**
 * The frame without the post-processing pipeline (no WebGPU, or the pipeline failed): the scene
 * draws without the overlay layer, then overlays (selection highlights, room assemblies) draw over
 * it with no scene-depth test, like the composite, whether or not the camera already enables that
 * layer.
 *
 * The overlay draw leaves the scene's background out. A renderer draws the background on every
 * `render`, and after `clearDepth` it passes the depth test everywhere, so it would paint over the
 * scene and leave only the overlays on the sky.
 *
 * `sceneContext` (Zopu): a renderer context node for the scene draw only, such as the daylight
 * room context the pipeline's scene pass would apply. The overlays draw with the renderer's own.
 */
export function renderDirect(
  renderer: DirectRenderer,
  scene: Scene,
  camera: Camera,
  sceneContext?: unknown,
): void {
  const mask = camera.layers.mask
  const autoClear = renderer.autoClear
  const rendererContext = renderer.contextNode
  const sceneNodes = scene as Scene & { backgroundNode?: unknown }
  const background = scene.background
  const backgroundNode = sceneNodes.backgroundNode
  try {
    camera.layers.disable(OVERLAY_LAYER)
    if (sceneContext !== undefined) renderer.contextNode = sceneContext
    renderer.render(scene, camera)
    if (sceneContext !== undefined) renderer.contextNode = rendererContext
    camera.layers.set(OVERLAY_LAYER)
    renderer.autoClear = false
    renderer.clearDepth()
    scene.background = null
    sceneNodes.backgroundNode = null
    renderer.render(scene, camera)
  } finally {
    camera.layers.mask = mask
    renderer.autoClear = autoClear
    if (sceneContext !== undefined) renderer.contextNode = rendererContext
    scene.background = background
    sceneNodes.backgroundNode = backgroundNode
  }
}
