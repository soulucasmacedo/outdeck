//! WGSL composition uses straight sRGB pixels, matching the deterministic CPU path.
//! Primitive/text rasterization and isolated nested groups remain Rust CPU stages.
#[cfg(not(target_arch = "wasm32"))]
use crate::RenderedArtboard;
use crate::raster::{Layer, LayerPlan, prepare_layers};
use crate::{AssetStore, RenderError, RenderResult, ResolvedScene, Viewport};
use wgpu::util::DeviceExt;

pub struct GpuCompositor {
    device: wgpu::Device,
    queue: wgpu::Queue,
    pipeline: wgpu::ComputePipeline,
    #[cfg(target_arch = "wasm32")]
    surface: Option<wgpu::Surface<'static>>,
    #[cfg(target_arch = "wasm32")]
    adapter: wgpu::Adapter,
    #[cfg(target_arch = "wasm32")]
    presentation: std::cell::RefCell<Option<(wgpu::TextureFormat, wgpu::RenderPipeline)>>,
    #[cfg(target_arch = "wasm32")]
    surface_size: std::cell::Cell<(u32, u32)>,
}
#[repr(C)]
#[derive(Clone, Copy, bytemuck::Pod, bytemuck::Zeroable)]
struct Params {
    width: u32,
    height: u32,
    blend: u32,
    count: u32,
    opacity: f32,
    pad: [f32; 3],
}
#[repr(C)]
#[derive(Clone, Copy, bytemuck::Pod, bytemuck::Zeroable)]
struct GpuCondition {
    channel: u32,
    pad: [u32; 3],
    source: [f32; 4],
    backdrop: [f32; 4],
}
impl GpuCompositor {
    pub async fn new() -> RenderResult<Self> {
        Self::initialize(None).await
    }
    #[cfg(target_arch = "wasm32")]
    pub async fn for_canvas(canvas: web_sys::HtmlCanvasElement) -> RenderResult<Self> {
        Self::initialize(Some(canvas)).await
    }
    async fn initialize(
        #[cfg(target_arch = "wasm32")] canvas: Option<web_sys::HtmlCanvasElement>,
        #[cfg(not(target_arch = "wasm32"))] _canvas: Option<()>,
    ) -> RenderResult<Self> {
        let instance = wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle());
        let adapter = instance
            .request_adapter(&wgpu::RequestAdapterOptions {
                power_preference: wgpu::PowerPreference::LowPower,
                ..Default::default()
            })
            .await
            .map_err(|e| RenderError::Gpu(e.to_string()))?;
        let (device, queue) = adapter
            .request_device(&wgpu::DeviceDescriptor {
                label: Some("OutDeck compositor"),
                required_limits: wgpu::Limits::default(),
                ..Default::default()
            })
            .await
            .map_err(|e| RenderError::Gpu(e.to_string()))?;
        #[cfg(target_arch = "wasm32")]
        let surface = canvas
            .map(|c| instance.create_surface(wgpu::SurfaceTarget::Canvas(c)))
            .transpose()
            .map_err(|e| RenderError::Gpu(e.to_string()))?;
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("OutDeck layer blend"),
            source: wgpu::ShaderSource::Wgsl(include_str!("compose.wgsl").into()),
        });
        let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("OutDeck composition"),
            layout: None,
            module: &shader,
            entry_point: Some("compose"),
            compilation_options: Default::default(),
            cache: None,
        });
        Ok(Self {
            device,
            queue,
            pipeline,
            #[cfg(target_arch = "wasm32")]
            surface,
            #[cfg(target_arch = "wasm32")]
            adapter,
            #[cfg(target_arch = "wasm32")]
            presentation: std::cell::RefCell::new(None),
            #[cfg(target_arch = "wasm32")]
            surface_size: std::cell::Cell::new((0, 0)),
        })
    }
    fn buffer(&self, label: &str, size: u64) -> wgpu::Buffer {
        self.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some(label),
            size,
            usage: wgpu::BufferUsages::STORAGE
                | wgpu::BufferUsages::COPY_SRC
                | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        })
    }
    fn uniform(&self, w: u32, h: u32, layer: &Layer) -> wgpu::Buffer {
        self.device
            .create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: Some("Layer parameters"),
                contents: bytemuck::bytes_of(&Params {
                    width: w,
                    height: h,
                    blend: layer.blend,
                    count: layer.conditions.len() as u32,
                    opacity: layer.opacity,
                    pad: [0.; 3],
                }),
                usage: wgpu::BufferUsages::UNIFORM,
            })
    }
    fn compose_layer(
        &self,
        encoder: &mut wgpu::CommandEncoder,
        w: u32,
        h: u32,
        backdrop: &wgpu::Buffer,
        source: &wgpu::Buffer,
        output: &wgpu::Buffer,
        layer: &Layer,
    ) {
        let uniform = self.uniform(w, h, layer);
        let mut conditions: Vec<_> = layer
            .conditions
            .iter()
            .map(|c| GpuCondition {
                channel: c.channel,
                pad: [0; 3],
                source: c.source,
                backdrop: c.backdrop,
            })
            .collect();
        if conditions.is_empty() {
            conditions.push(GpuCondition {
                channel: 0,
                pad: [0; 3],
                source: [0., 0., 1., 1.],
                backdrop: [0., 0., 1., 1.],
            });
        }
        let conditions = self
            .device
            .create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: Some("Blend If thresholds"),
                contents: bytemuck::cast_slice(&conditions),
                usage: wgpu::BufferUsages::STORAGE,
            });
        let bind = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("Blend inputs"),
            layout: &self.pipeline.get_bind_group_layout(0),
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: backdrop.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: source.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: output.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: uniform.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 4,
                    resource: conditions.as_entire_binding(),
                },
            ],
        });
        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("Blend layer"),
            timestamp_writes: None,
        });
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, &bind, &[]);
        pass.dispatch_workgroups(w.div_ceil(8), h.div_ceil(8), 1);
    }
    fn compose(&self, plan: &LayerPlan) -> RenderResult<wgpu::Buffer> {
        let (w, h) = (plan.width, plan.height);
        let size = w as u64 * h as u64 * 4;
        if size > self.device.limits().max_storage_buffer_binding_size as u64 {
            return Err(RenderError::Gpu(
                "Viewport exceeds adapter storage limit".into(),
            ));
        }
        let mut encoder = self.device.create_command_encoder(&Default::default());
        let mut whole = self.buffer("Canvas backdrop", size);
        encoder.clear_buffer(&whole, 0, None);
        for board in &plan.boards {
            let mut current = self.buffer("Artboard backdrop", size);
            let mut next = self.buffer("Artboard output", size);
            encoder.clear_buffer(&current, 0, None);
            for layer in board {
                let source = self
                    .device
                    .create_buffer_init(&wgpu::util::BufferInitDescriptor {
                        label: Some("Rasterized layer"),
                        contents: &layer.rgba,
                        usage: wgpu::BufferUsages::STORAGE,
                    });
                self.compose_layer(&mut encoder, w, h, &current, &source, &next, layer);
                std::mem::swap(&mut current, &mut next);
            }
            let result = self.buffer("Canvas output", size);
            self.compose_layer(
                &mut encoder,
                w,
                h,
                &whole,
                &current,
                &result,
                &Layer {
                    rgba: vec![],
                    opacity: 1.,
                    blend: 0,
                    conditions: vec![],
                },
            );
            whole = result;
        }
        self.queue.submit([encoder.finish()]);
        Ok(whole)
    }
    #[cfg(not(target_arch = "wasm32"))]
    pub fn render(
        &self,
        scene: &ResolvedScene,
        viewport: &Viewport,
        assets: &AssetStore,
    ) -> RenderResult<RenderedArtboard> {
        let plan = prepare_layers(scene, viewport, assets)?;
        let output = self.compose(&plan)?;
        let size = plan.width as u64 * plan.height as u64 * 4;
        let read = self.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("OutDeck readback"),
            size,
            usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let mut encoder = self.device.create_command_encoder(&Default::default());
        encoder.copy_buffer_to_buffer(&output, 0, &read, 0, size);
        self.queue.submit([encoder.finish()]);
        let (tx, rx) = std::sync::mpsc::channel();
        read.slice(..).map_async(wgpu::MapMode::Read, move |r| {
            let _ = tx.send(r);
        });
        self.device
            .poll(wgpu::PollType::wait_indefinitely())
            .map_err(|e| RenderError::Gpu(e.to_string()))?;
        rx.recv()
            .map_err(|e| RenderError::Gpu(e.to_string()))?
            .map_err(|e| RenderError::Gpu(e.to_string()))?;
        let rgba = read.slice(..).get_mapped_range().to_vec();
        read.unmap();
        Ok(RenderedArtboard {
            width: plan.width,
            height: plan.height,
            rgba,
            warnings: vec![],
        })
    }
    #[cfg(target_arch = "wasm32")]
    pub fn present(
        &self,
        scene: &ResolvedScene,
        viewport: &Viewport,
        assets: &AssetStore,
    ) -> RenderResult<()> {
        let plan = prepare_layers(scene, viewport, assets)?;
        let pixels = self.compose(&plan)?;
        let surface = self
            .surface
            .as_ref()
            .ok_or_else(|| RenderError::Gpu("No canvas surface".into()))?;
        let caps = surface.get_capabilities(&self.adapter);
        let format = caps
            .formats
            .iter()
            .copied()
            .find(|f| !f.is_srgb())
            .unwrap_or(caps.formats[0]);
        let mut config = surface
            .get_default_config(&self.adapter, plan.width, plan.height)
            .ok_or_else(|| RenderError::Gpu("No surface configuration".into()))?;
        config.format = format;
        config.alpha_mode = if caps
            .alpha_modes
            .contains(&wgpu::CompositeAlphaMode::PostMultiplied)
        {
            wgpu::CompositeAlphaMode::PostMultiplied
        } else {
            wgpu::CompositeAlphaMode::Opaque
        };
        if self.surface_size.get() != (plan.width, plan.height) {
            surface.configure(&self.device, &config);
            self.surface_size.set((plan.width, plan.height));
        }
        let frame = match surface.get_current_texture() {
            wgpu::CurrentSurfaceTexture::Success(frame) => frame,
            wgpu::CurrentSurfaceTexture::Suboptimal(frame) => {
                self.surface_size.set((0, 0));
                frame
            }
            wgpu::CurrentSurfaceTexture::Timeout | wgpu::CurrentSurfaceTexture::Occluded => {
                return Ok(());
            }
            wgpu::CurrentSurfaceTexture::Outdated => {
                self.surface_size.set((0, 0));
                return Ok(());
            }
            other => {
                return Err(RenderError::Gpu(format!(
                    "Canvas surface unavailable: {other:?}"
                )));
            }
        };
        let view = frame.texture.create_view(&Default::default());
        let mut cached = self.presentation.borrow_mut();
        if cached.as_ref().is_none_or(|(f, _)| *f != format) {
            let shader = self
                .device
                .create_shader_module(wgpu::ShaderModuleDescriptor {
                    label: Some("OutDeck presentation"),
                    source: wgpu::ShaderSource::Wgsl(include_str!("present.wgsl").into()),
                });
            let pipeline = self
                .device
                .create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                    label: Some("Canvas presentation"),
                    layout: None,
                    vertex: wgpu::VertexState {
                        module: &shader,
                        entry_point: Some("vertex"),
                        compilation_options: Default::default(),
                        buffers: &[],
                    },
                    primitive: Default::default(),
                    depth_stencil: None,
                    multisample: Default::default(),
                    fragment: Some(wgpu::FragmentState {
                        module: &shader,
                        entry_point: Some("fragment"),
                        compilation_options: Default::default(),
                        targets: &[Some(wgpu::ColorTargetState {
                            format,
                            blend: None,
                            write_mask: wgpu::ColorWrites::ALL,
                        })],
                    }),
                    multiview_mask: None,
                    cache: None,
                });
            *cached = Some((format, pipeline));
        }
        let pipeline = &cached.as_ref().unwrap().1;
        let uniform = self.uniform(
            plan.width,
            plan.height,
            &Layer {
                rgba: vec![],
                opacity: 1.,
                blend: 0,
                conditions: vec![],
            },
        );
        let bind = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: None,
            layout: &pipeline.get_bind_group_layout(0),
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: pixels.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: uniform.as_entire_binding(),
                },
            ],
        });
        let mut encoder = self.device.create_command_encoder(&Default::default());
        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: &view,
                    depth_slice: None,
                    resolve_target: None,
                    ops: wgpu::Operations {
                        load: wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT),
                        store: wgpu::StoreOp::Store,
                    },
                })],
                ..Default::default()
            });
            pass.set_pipeline(&pipeline);
            pass.set_bind_group(0, &bind, &[]);
            pass.draw(0..3, 0..1);
        }
        self.queue.submit([encoder.finish()]);
        frame.present();
        Ok(())
    }
}
