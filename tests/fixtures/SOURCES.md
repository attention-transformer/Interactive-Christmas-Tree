# 合成手势测试素材

这两张图片由 Laurence Moroney 用 CGI 制作，来自 [Rock Paper Scissors Dataset](https://laurencemoroney.com/datasets.html#rock-paper-scissors-dataset)，按 [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/) 使用。图片仅用于浏览器测试。

| 测试文件 | 原始文件 |
| --- | --- |
| `open-palm.png` | [testpaper01-00.png](https://laurencemoroney.com/assets/testpaper01-00.png) |
| `closed-fist.png`（仅用于诊断） | [rock06ck02-085.png](https://laurencemoroney.com/assets/rock06ck02-085.png) |

实测中，离线模型持续把这张合成拳图分类为 `None`。浏览器测试用模拟的 `Closed_Fist` 验证聚合链路，用实际模型识别张掌素材并验证散开。可加 `--inspect-cgi-fist` 查看拳图的原始分类。

`synthetic-open-palm.json` 是手工构造的 21 个测试坐标，用于重复验证低置信度、挥动和缺点等情况。
