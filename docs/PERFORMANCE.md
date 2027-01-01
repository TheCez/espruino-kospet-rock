# Display transfer model

`src/graphics/transfer-model.js` models raw SPI wire time at the verified
32 MHz setting. It deliberately excludes command/DMA/controller overhead.

| Mode | framebuffer | full frame wire payload | ideal wire time |
| --- | ---: | ---: | ---: |
| Current native palette/RGB444 | 33,600 B | 100,800 B + commands | 25.2 ms |
| RGB565 full framebuffer | 134,400 B | 134,400 B + commands | 33.6 ms |
| RGB565 240×20 dirty band | none required | 9,600 B + commands | 2.4 ms |

The current native `LCD_SPI` path compiles with dirty rectangles, but neither
timing nor colour output has been measured on a watch. This model therefore
selects partial updates as the next implementation target rather than claiming
that a full RGB565 framebuffer is faster or affordable.
