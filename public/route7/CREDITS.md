# Route 7 rendering assets

The following [Poly Haven assets](https://polyhaven.com/license) are CC0. These files load with Lung Cheung Road only.

| Local file | Source | Artist | Use |
| --- | --- | --- | --- |
| day.hdr | [Kloofendal 43d Clear Pure Sky](https://polyhaven.com/a/kloofendal_43d_clear_puresky) | Greg Zaal | 2K equirectangular daylight sky |
| asphalt_04-d.webp | [Asphalt 04](https://polyhaven.com/a/asphalt_04) | Jenelle van Heerden, Sergej Majboroda | Diffuse scan converted to WebP |
| asphalt_02-d.webp | [Asphalt 02](https://polyhaven.com/a/asphalt_02) | Rob Tuytel | Diffuse scan converted to WebP |
| concrete_wall_006-d.webp | [Concrete Wall 006](https://polyhaven.com/a/concrete_wall_006) | Dario Barresi, Charlotte Baglioni | Diffuse scan converted to WebP |
| canopy.webp | [Island Tree 01](https://polyhaven.com/a/island_tree_01) | Rob Tuytel, Rico Cilliers | Transparent Blender render of the tree model |
| roadside.webp | [Tree Small 02](https://polyhaven.com/a/tree_small_02) | Rico Cilliers | Transparent Blender render of the tree model |

The two reflection panoramas were rendered in the game at Diamond Hill. Each covers the full sphere at 1024 × 512 pixels. The shaders sample the appropriate day or night panorama by reflected direction. Reflections change with viewing angle, but nearby moving traffic and the exact surroundings at every bend are absent.

The ridge, car park and street details are artistic approximations. No dashcam footage or frames are bundled.

## Original texture artwork

The six WebP maps below use AI-generated artwork made for this project. They are illustrative assets. They contain no pixels from the dashcam footage.

* `estate.webp` and `retail.webp` provide the window, shop and interior detail. The scene adds the slab edges, piers, mullions and service runs as geometry.
* `districts.webp` contains four elevations for slab housing, glazed bays, recessed balconies and office window bands. Colours, roof structures and building assignments are artistic approximations informed by the supplied driving video. No Google Street View imagery is included.
* `lenses.webp` provides the optical detail of the player's rear lamps. A separate shader mask responds to braking.
* `hatch.webp` supplies the rear glass, lamps and paint on the rival hatchback. Its brake lights use a separate mask.
* `traffic.webp` is a paint atlas for the modelled minibus, taxi and double-decker rear panels. The route number and plate markings are decorative, and repeat across the fleet.

The contact shading pass runs when WebGL can render to floating-point colour buffers and the drawing buffer is at most three megapixels. Larger displays and unsupported devices keep the standard rendering path. All vehicle and architectural geometry is available in both paths.
