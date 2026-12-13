# Modelo de detección de personas

`centernet.json` y `centernet.bin`: detector de objetos CenterNet (MobileNetV3, clases COCO) que VIRALCLIP usa
para encontrar a las personas al encuadrar los clips («Seguir a quien habla»).

- Copiado sin cambios de la librería [Human](https://github.com/vladmandic/human) 3.3.6 (`models/centernet.*`),
  licencia MIT, Copyright (c) Vladimir Mandic.
- Modelo original: [mobilenetv3_centernet](https://github.com/610265158/mobilenetv3_centernet).

MIT License — Permission is hereby granted, free of charge, to any person obtaining a copy of this software and
associated documentation files (the "Software"), to deal in the Software without restriction, including without
limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the
Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:
The above copyright notice and this permission notice shall be included in all copies or substantial portions of
the Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED.
