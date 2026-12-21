--[[
	OBBY AVENTURA - Script del servidor
	Pégalo como "Script" dentro de ServerScriptService.
	Construye el mapa completo automáticamente al iniciar el juego:
	saltos, lava, barras giratorias, plataformas que desaparecen y escaleras.
	Incluye checkpoints, monedas, tabla de puntos y guardado de progreso.
]]

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")
local TweenService = game:GetService("TweenService")
local DataStoreService = game:GetService("DataStoreService")
local CollectionService = game:GetService("CollectionService")
local MarketplaceService = game:GetService("MarketplaceService")

----------------------------------------------------------------------
-- CONFIGURACIÓN (cambia estos valores a tu gusto)
----------------------------------------------------------------------
local CONFIG = {
	SEMILLA = 2026,            -- cambia el número para generar otro mapa
	MONEDAS_POR_META = 25,     -- premio por terminar un mundo (se multiplica por el número del mundo)
	SEGUNDOS_MONEDA = 10,      -- tiempo en que reaparece una moneda
	GUARDAR_PROGRESO = true,   -- guarda Etapa y Monedas entre partidas
}

local COLORES = {
	Color3.fromRGB(0, 170, 255),
	Color3.fromRGB(170, 85, 255),
	Color3.fromRGB(255, 120, 200),
	Color3.fromRGB(255, 200, 0),
	Color3.fromRGB(0, 220, 140),
	Color3.fromRGB(255, 140, 40),
}
local COLOR_LAVA = Color3.fromRGB(255, 60, 30)

-- ARTÍCULOS DE LA TIENDA (puedes cambiar nombres y precios)
local ARTICULOS = {
	{ Id = "Luz",        Nombre = "Aura brillante",   Icono = "💡", Precio = 10, Descripcion = "Brillas con una luz de color" },
	{ Id = "Rastro",     Nombre = "Rastro arcoíris",  Icono = "🌈", Precio = 20, Descripcion = "Dejas un rastro de colores al correr" },
	{ Id = "Velocidad",  Nombre = "Zapatillas veloces", Icono = "⚡", Precio = 50, Descripcion = "Corres un 50% más rápido" },
	{ Id = "SuperSalto", Nombre = "Súper salto",      Icono = "🦘", Precio = 80, Descripcion = "Saltas mucho más alto" },
}
local ARTICULO_POR_ID = {}
for i, a in ipairs(ARTICULOS) do
	a.Orden = i
	ARTICULO_POR_ID[a.Id] = a
end

-- PASES DE JUEGO Y PRODUCTOS CON ROBUX
-- Créalos en create.roblox.com (tu experiencia > Monetización) y pega aquí
-- el número de ID que te da Roblox. Con 0 aparecen como "No disponible".
local PASES = {
	{ Id = "VIP",         Tipo = "Pase",     RobloxId = 0, Nombre = "VIP",           Icono = "⭐", Descripcion = "Doble de monedas, etiqueta VIP y brillo dorado" },
	{ Id = "PackTienda",  Tipo = "Pase",     RobloxId = 0, Nombre = "Pack completo", Icono = "🛒", Descripcion = "Todos los artículos de la tienda para siempre" },
	{ Id = "SaltarEtapa", Tipo = "Producto", RobloxId = 0, Nombre = "Saltar etapa",  Icono = "⏭️", Descripcion = "Te lleva al siguiente checkpoint (no cuenta para récords)" },
}
local PASE_POR_ROBLOX_ID = {}
for i, pase in ipairs(PASES) do
	pase.Orden = i
	if pase.RobloxId ~= 0 then PASE_POR_ROBLOX_ID[pase.RobloxId] = pase end
end

local function multiplicador(jugador)
	return jugador:GetAttribute("Pase_VIP") and 2 or 1
end

local rng = Random.new(CONFIG.SEMILLA)

----------------------------------------------------------------------
-- EVENTOS REMOTOS (servidor <-> pantalla del jugador)
----------------------------------------------------------------------
local remotos = ReplicatedStorage:FindFirstChild("ObbyRemotos") or Instance.new("Folder")
remotos.Name = "ObbyRemotos"
remotos.Parent = ReplicatedStorage

local function remoto(nombre)
	local r = remotos:FindFirstChild(nombre) or Instance.new("RemoteEvent")
	r.Name = nombre
	r.Parent = remotos
	return r
end
local notificar = remoto("Notificar")
local reiniciar = remoto("Reiniciar")
local comprar = remoto("Comprar")
local equipar = remoto("Equipar")
local abrirTienda = remoto("AbrirTienda")
local irAMundo = remoto("IrAMundo")
local sonido = remoto("Sonido") -- le dice a la pantalla del jugador qué sonido tocar

-- El catálogo se publica en ReplicatedStorage para que la pantalla lo muestre
local catalogo = remotos:FindFirstChild("Catalogo") or Instance.new("Folder")
catalogo.Name = "Catalogo"
catalogo:ClearAllChildren()
catalogo.Parent = remotos
for _, a in ipairs(ARTICULOS) do
	local c = Instance.new("Configuration")
	c.Name = a.Id
	for _, campo in ipairs({ "Nombre", "Icono", "Precio", "Descripcion", "Orden" }) do
		c:SetAttribute(campo, a[campo])
	end
	c.Parent = catalogo
end

-- Lista de pases para la tienda de la pantalla
local carpetaPases = remotos:FindFirstChild("Pases") or Instance.new("Folder")
carpetaPases.Name = "Pases"
carpetaPases:ClearAllChildren()
carpetaPases.Parent = remotos
for _, pase in ipairs(PASES) do
	local c = Instance.new("Configuration")
	c.Name = pase.Id
	for _, campo in ipairs({ "Tipo", "RobloxId", "Nombre", "Icono", "Descripcion", "Orden" }) do
		c:SetAttribute(campo, pase[campo])
	end
	c.Parent = carpetaPases
end

----------------------------------------------------------------------
-- UTILIDADES
----------------------------------------------------------------------
local viejo = workspace:FindFirstChild("ObbyMapa")
if viejo then viejo:Destroy() end
local mapa = Instance.new("Folder")
mapa.Name = "ObbyMapa"
mapa.Parent = workspace

local function crearParte(props)
	local p = Instance.new(props.Clase or "Part")
	p.Anchored = true
	p.TopSurface = Enum.SurfaceType.Smooth
	p.BottomSurface = Enum.SurfaceType.Smooth
	p.Material = Enum.Material.SmoothPlastic
	for k, v in pairs(props) do
		if k ~= "Clase" and k ~= "Parent" then
			p[k] = v
		end
	end
	p.Parent = props.Parent or mapa
	return p
end

-- Estilo del mundo que se está construyendo (lo cambia la parte "CONSTRUIR LOS MUNDOS")
local estilo = {
	material = Enum.Material.SmoothPlastic,
	escalaHueco = 1,       -- en gravedad baja los saltos llegan más lejos: huecos más grandes
	fuerzaTrampolin = 95,  -- velocidad hacia arriba que da un trampolín
	centroX = 0,           -- centro del mundo (los saltos no se alejan más de 12 studs a los lados)
}

-- Crea una plataforma cuya superficie superior queda en "arriba" (Vector3)
local function plataforma(arriba, tamano, color, nombre)
	return crearParte({
		Name = nombre or "Plataforma",
		Size = tamano,
		Position = arriba - Vector3.new(0, tamano.Y / 2, 0),
		Color = color,
		Material = estilo.material,
	})
end

local function humanoideDe(hit)
	local modelo = hit:FindFirstAncestorOfClass("Model")
	if not modelo then return nil end
	local hum = modelo:FindFirstChildOfClass("Humanoid")
	if hum and hum.Health > 0 then
		return hum, modelo
	end
	return nil
end

local function jugadorDe(hit)
	local hum, modelo = humanoideDe(hit)
	if not hum then return nil end
	return Players:GetPlayerFromCharacter(modelo)
end

local function hacerMortal(parte, color)
	parte.Material = Enum.Material.Neon
	parte.Color = color or COLOR_LAVA
	parte.Touched:Connect(function(hit)
		local hum = humanoideDe(hit)
		if hum then hum.Health = 0 end
	end)
end

local function etiqueta(parte, texto, color)
	local bb = Instance.new("BillboardGui")
	bb.Size = UDim2.fromOffset(220, 60)
	bb.StudsOffset = Vector3.new(0, 6, 0)
	bb.AlwaysOnTop = false
	bb.MaxDistance = 120
	bb.Parent = parte
	local t = Instance.new("TextLabel")
	t.Size = UDim2.fromScale(1, 1)
	t.BackgroundTransparency = 1
	t.Text = texto
	t.TextScaled = true
	t.Font = Enum.Font.FredokaOne
	t.TextColor3 = color or Color3.new(1, 1, 1)
	t.TextStrokeTransparency = 0.2
	t.Parent = bb
end

----------------------------------------------------------------------
-- OBJETOS ANIMADOS
----------------------------------------------------------------------
local giratorios = {} -- { parte, centro, velocidad }
local monedas = {}    -- { parte, base }
local pendulos = {}   -- { brazo, hacha, pivote, largo, velocidad, fase, amplitud }
local peligrosMoviles = {} -- partes mortales que se mueven (se revisan cada 0,1 s)

local function crearMoneda(arriba)
	local base = arriba + Vector3.new(0, 2.5, 0)
	local m = crearParte({
		Name = "Moneda",
		Shape = Enum.PartType.Cylinder,
		Size = Vector3.new(0.4, 3, 3),
		Position = base,
		Color = Color3.fromRGB(255, 210, 0),
		Material = Enum.Material.Neon,
		CanCollide = false,
	})
	local activa = true
	m.Touched:Connect(function(hit)
		if not activa then return end
		local jugador = jugadorDe(hit)
		local stats = jugador and jugador:FindFirstChild("leaderstats")
		if not stats then return end
		activa = false
		stats.Monedas.Value += multiplicador(jugador)
		sonido:FireClient(jugador, "Moneda")
		m.Transparency = 1
		task.wait(CONFIG.SEGUNDOS_MONEDA)
		m.Transparency = 0
		activa = true
	end)
	table.insert(monedas, { parte = m, base = base })
end

local function hacerDesaparecer(parte, retraso)
	local ocupada = false
	local original = parte.Transparency
	local crujido = Instance.new("Sound") -- sonido 3D: lo oyen los que están cerca
	crujido.SoundId = "rbxasset://sounds/snap.mp3"
	crujido.Volume = 0.7
	crujido.RollOffMaxDistance = 60
	crujido.Parent = parte
	parte.Touched:Connect(function(hit)
		if ocupada or not humanoideDe(hit) then return end
		ocupada = true
		crujido:Play()
		TweenService:Create(parte, TweenInfo.new(retraso), { Transparency = 0.85 }):Play()
		task.wait(retraso)
		parte.CanCollide = false
		parte.Transparency = 1
		task.wait(3)
		parte.CanCollide = true
		parte.Transparency = original
		ocupada = false
	end)
end

----------------------------------------------------------------------
-- SECCIONES DE OBSTÁCULOS
-- Cada sección recibe "cursor" (borde delantero de la última plataforma,
-- a la altura de su superficie) y devuelve el nuevo cursor.
-- "dif" va de 0 (fácil) a 1 (difícil).
----------------------------------------------------------------------
local Secciones = {}

function Secciones.Saltos(cursor, dif, color)
	local pos = cursor
	for i = 1, 6 do
		local hueco = (4 + dif * 4 + rng:NextNumber(0, 1)) * estilo.escalaHueco
		local lado = 6 - dif * 2.5
		local x = math.clamp(pos.X + rng:NextNumber(-4, 4), estilo.centroX - 12, estilo.centroX + 12)
		local arriba = Vector3.new(x, pos.Y + rng:NextNumber(0, 1.2), pos.Z + hueco + lado / 2)
		plataforma(arriba, Vector3.new(lado, 1, lado), color, "Salto")
		if i == 3 then crearMoneda(arriba) end
		pos = Vector3.new(x, arriba.Y, arriba.Z + lado / 2)
	end
	return pos
end

function Secciones.Lava(cursor, dif, color)
	local cantidad = 4 + math.floor(dif * 3)
	local largo = 8 * cantidad + 8
	local ancho = 10 - dif * 4
	local inicioZ = cursor.Z + 3
	plataforma(Vector3.new(cursor.X, cursor.Y, inicioZ + largo / 2), Vector3.new(ancho, 1, largo), color, "Pasillo")
	local fondo = 2 + dif * 2.5
	for i = 1, cantidad do
		local franja = crearParte({
			Name = "Lava",
			Size = Vector3.new(ancho, 0.6, fondo),
			Position = Vector3.new(cursor.X, cursor.Y + 0.3, inicioZ + 8 * i),
		})
		hacerMortal(franja)
	end
	crearMoneda(Vector3.new(cursor.X, cursor.Y, inicioZ + 8 * cantidad + 4))
	return Vector3.new(cursor.X, cursor.Y, inicioZ + largo)
end

function Secciones.Giratorio(cursor, dif, color, etapa)
	local radio = 12
	local centro = Vector3.new(cursor.X, cursor.Y, cursor.Z + 2 + radio)
	crearParte({
		Name = "Disco",
		Shape = Enum.PartType.Cylinder,
		Size = Vector3.new(1, radio * 2, radio * 2),
		CFrame = CFrame.new(centro - Vector3.new(0, 0.5, 0)) * CFrame.Angles(0, 0, math.rad(90)),
		Color = color,
	})
	crearParte({
		Name = "Eje",
		Shape = Enum.PartType.Cylinder,
		Size = Vector3.new(4, 2, 2),
		CFrame = CFrame.new(centro + Vector3.new(0, 2, 0)) * CFrame.Angles(0, 0, math.rad(90)),
		Color = Color3.fromRGB(60, 60, 60),
	})
	local barra = crearParte({
		Name = "BarraGiratoria",
		Size = Vector3.new(radio * 2 - 1, 1.2, 1.2),
		Position = centro + Vector3.new(0, 1.2, 0),
		CanCollide = false,
	})
	hacerMortal(barra)
	local sentido = (etapa % 2 == 0) and 1 or -1
	table.insert(peligrosMoviles, barra)
	table.insert(giratorios, {
		parte = barra,
		centro = centro + Vector3.new(0, 1.2, 0),
		velocidad = (1.2 + dif * 1.6) * sentido,
	})
	crearMoneda(centro + Vector3.new(radio * 0.6, 0, 0))
	return Vector3.new(cursor.X, cursor.Y, centro.Z + radio)
end

function Secciones.Desaparecen(cursor, dif, color)
	local pos = cursor
	for i = 1, 6 do
		local hueco = (3 + dif * 2) * estilo.escalaHueco
		local arriba = Vector3.new(pos.X, pos.Y, pos.Z + hueco + 2.5)
		local p = plataforma(arriba, Vector3.new(5, 1, 5), color, "Desaparece")
		p.Material = Enum.Material.Glass
		p.Transparency = 0.3
		hacerDesaparecer(p, 0.5 + (1 - dif) * 0.7)
		if i == 4 then crearMoneda(arriba) end
		pos = Vector3.new(pos.X, arriba.Y, arriba.Z + 2.5)
	end
	return pos
end

function Secciones.Escalera(cursor, dif, color)
	local alto = 12 + math.floor(dif * 4) * 2
	local base = Vector3.new(cursor.X, cursor.Y, cursor.Z + 3 + 4)
	plataforma(base, Vector3.new(8, 1, 8), color, "BaseEscalera")
	local frenteBase = base.Z + 4
	crearParte({
		Clase = "TrussPart",
		Name = "Escalera",
		Size = Vector3.new(2, alto + 2, 2),
		Position = Vector3.new(cursor.X, cursor.Y + (alto + 2) / 2, frenteBase + 1),
		Color = Color3.fromRGB(90, 90, 90),
	})
	local arriba = Vector3.new(cursor.X, cursor.Y + alto, frenteBase + 2 + 4)
	plataforma(arriba, Vector3.new(8, 1, 8), color, "CimaEscalera")
	crearMoneda(arriba)
	return Vector3.new(cursor.X, arriba.Y, arriba.Z + 4)
end

-- Trampolines: la pantalla del jugador da el impulso (ver ObbyPantalla)
function Secciones.Trampolines(cursor, dif, color)
	local pos = cursor
	for i = 1, 2 do
		local base = Vector3.new(pos.X, pos.Y, pos.Z + 3 + 4)
		plataforma(base, Vector3.new(8, 1, 8), color, "BaseTrampolin")
		local t = plataforma(base + Vector3.new(0, 0.6, 0), Vector3.new(5, 0.6, 5),
			Color3.fromRGB(255, 80, 200), "Trampolin")
		t.Material = Enum.Material.Neon
		t:SetAttribute("Fuerza", estilo.fuerzaTrampolin) -- velocidad hacia arriba (≈ 23 studs de altura)
		CollectionService:AddTag(t, "Trampolin")
		local alta = Vector3.new(pos.X, base.Y + 14 + dif * 3, base.Z + 4 + 4 + 4)
		plataforma(alta, Vector3.new(8, 1, 8), color, "PlataformaAlta")
		if i == 2 then crearMoneda(alta) end
		pos = Vector3.new(alta.X, alta.Y, alta.Z + 4)
	end
	return pos
end

-- Cintas transportadoras: empujan hacia los lados o hacia atrás
function Secciones.Cintas(cursor, dif, color)
	local largo = 8
	local inicioZ = cursor.Z + 3
	for i = 1, 5 do
		local centro = Vector3.new(cursor.X, cursor.Y, inicioZ + (i - 0.5) * largo)
		local cinta = plataforma(centro, Vector3.new(8, 1, largo),
			i % 2 == 0 and Color3.fromRGB(255, 200, 0) or Color3.fromRGB(60, 60, 70), "Cinta")
		cinta.Material = Enum.Material.DiamondPlate
		local empuje
		if i == 3 then
			empuje = Vector3.new(0, 0, -(8 + dif * 5)) -- hacia atrás
		else
			empuje = Vector3.new((i % 2 == 0 and 1 or -1) * (5 + dif * 7), 0, 0) -- hacia un lado
		end
		cinta.AssemblyLinearVelocity = empuje -- una parte anclada con velocidad mueve lo que tiene encima
		cinta:SetAttribute("Empuje", empuje)
		CollectionService:AddTag(cinta, "Cinta")
		if i == 4 then crearMoneda(centro) end
	end
	return Vector3.new(cursor.X, cursor.Y, inicioZ + 5 * largo)
end

-- Plataforma con física que va y viene (lleva al jugador encima)
local function plataformaMovil(arriba, eje, desde, hasta, velocidad, espera, color)
	local ancla = crearParte({
		Name = "AnclaMovil",
		Size = Vector3.new(1, 1, 1),
		Position = arriba - Vector3.new(0, 0.5, 0),
		Transparency = 1,
		CanCollide = false,
		CanTouch = false,
		CanQuery = false,
	})
	local p = crearParte({
		Name = "PlataformaMovil",
		Size = Vector3.new(7, 1, 7),
		Position = arriba - Vector3.new(0, 0.5, 0),
		Color = color,
		Material = Enum.Material.Metal,
		Anchored = false,
	})
	local marco = CFrame.fromMatrix(Vector3.zero, eje, Vector3.yAxis)
	local a0 = Instance.new("Attachment")
	a0.CFrame = marco
	a0.Parent = ancla
	local a1 = Instance.new("Attachment")
	a1.CFrame = marco
	a1.Parent = p
	local guia = Instance.new("PrismaticConstraint")
	guia.Attachment0 = a0
	guia.Attachment1 = a1
	guia.ActuatorType = Enum.ActuatorType.Servo
	guia.ServoMaxForce = 1e7
	guia.Speed = velocidad
	guia.Parent = p
	p:SetNetworkOwner(nil) -- la mueve el servidor, así todos la ven igual
	local viaje = math.abs(hasta - desde) / velocidad
	task.spawn(function()
		task.wait(espera)
		while p.Parent do
			guia.TargetPosition = hasta
			task.wait(viaje + 1)
			guia.TargetPosition = desde
			task.wait(viaje + 1)
		end
	end)
end

function Secciones.Moviles(cursor, dif, color)
	-- 1) Ferri: cruza un gran hueco hacia delante
	local distancia = 22
	local salida = Vector3.new(cursor.X, cursor.Y, cursor.Z + 1 + 3.5)
	plataformaMovil(salida, Vector3.zAxis, 0, distancia, 8 + dif * 4, 0, color)
	local medio = Vector3.new(cursor.X, cursor.Y, salida.Z + distancia + 3.5 + 1 + 4)
	plataforma(medio, Vector3.new(8, 1, 8), color, "Descanso")
	crearMoneda(medio)
	-- 2) Dos plataformas que van de lado a lado
	local z = medio.Z + 4
	for i = 1, 2 do
		local centro = Vector3.new(cursor.X, cursor.Y, z + 3 + 3.5)
		plataformaMovil(centro, Vector3.xAxis, -6, 6, 5 + dif * 5, i * 0.8, color)
		z = centro.Z + 3.5
	end
	return Vector3.new(cursor.X, cursor.Y, z)
end

-- Péndulos: hachas de lava que se balancean sobre un puente estrecho
function Secciones.Pendulos(cursor, dif, color, etapa)
	local largoPuente = 44
	local ancho = 5 - dif
	local inicioZ = cursor.Z + 3
	plataforma(Vector3.new(cursor.X, cursor.Y, inicioZ + largoPuente / 2),
		Vector3.new(ancho, 1, largoPuente), color, "Puente")
	local brazoLargo = 12
	for i = 1, 3 do
		local z = inicioZ + 10 + (i - 1) * 12
		local pivote = CFrame.new(cursor.X, cursor.Y + 14, z)
		crearParte({
			Name = "Viga",
			Size = Vector3.new(16, 1, 1),
			CFrame = pivote,
			Color = Color3.fromRGB(70, 70, 80),
		})
		local brazo = crearParte({
			Name = "Brazo",
			Size = Vector3.new(0.5, brazoLargo, 0.5),
			Color = Color3.fromRGB(90, 90, 90),
			CanCollide = false,
			CanTouch = false,
			CanQuery = false,
		})
		local hacha = crearParte({
			Name = "Hacha",
			Size = Vector3.new(3, 3, 3),
			CanCollide = false,
		})
		hacerMortal(hacha)
		table.insert(peligrosMoviles, hacha)
		table.insert(pendulos, {
			brazo = brazo,
			hacha = hacha,
			pivote = pivote,
			largo = brazoLargo,
			velocidad = 2 + dif * 1.5,
			fase = i * 1.3 + etapa,
			amplitud = 1,
		})
	end
	crearMoneda(Vector3.new(cursor.X, cursor.Y, inicioZ + largoPuente - 3))
	return Vector3.new(cursor.X, cursor.Y, inicioZ + largoPuente)
end

-- Carámbanos: picos de hielo que caen del techo (la sombra azul avisa dónde)
function Secciones.Carambanos(cursor, dif, color)
	local largo = 46
	local inicioZ = cursor.Z + 3
	plataforma(Vector3.new(cursor.X, cursor.Y, inicioZ + largo / 2), Vector3.new(7, 1, largo), color, "PuenteHelado")
	for i = 1, 5 do
		local z = inicioZ + 5 + (i - 1) * 9
		local arriba = CFrame.new(cursor.X, cursor.Y + 16, z)
		local abajo = CFrame.new(cursor.X, cursor.Y + 2.5, z)
		local sombra = crearParte({
			Name = "Sombra",
			Shape = Enum.PartType.Cylinder,
			Size = Vector3.new(0.1, 6, 6),
			CFrame = CFrame.new(cursor.X, cursor.Y + 0.06, z) * CFrame.Angles(0, 0, math.rad(90)),
			Color = Color3.fromRGB(60, 120, 255),
			Material = Enum.Material.Neon,
			Transparency = 0.85,
			CanCollide = false,
			CanTouch = false,
			CanQuery = false,
		})
		local pico = crearParte({ Name = "Carambano", Size = Vector3.new(3, 5, 3), CFrame = arriba, CanCollide = false })
		hacerMortal(pico, Color3.fromRGB(170, 230, 255))
		table.insert(peligrosMoviles, pico)
		local caida = TweenInfo.new(0.35, Enum.EasingStyle.Quad, Enum.EasingDirection.In)
		local subida = TweenInfo.new(1.2, Enum.EasingStyle.Sine)
		task.spawn(function()
			task.wait(i * 0.7)
			while pico.Parent do
				sombra.Transparency = 0.3 -- ¡aviso!
				task.wait(0.7 - dif * 0.25)
				TweenService:Create(pico, caida, { CFrame = abajo }):Play()
				task.wait(0.35 + 0.5)
				sombra.Transparency = 0.85
				TweenService:Create(pico, subida, { CFrame = arriba }):Play()
				task.wait(1.2 + 1.2 - dif * 0.6 + math.random() * 0.8)
			end
		end)
	end
	crearMoneda(Vector3.new(cursor.X, cursor.Y, inicioZ + largo - 3))
	return Vector3.new(cursor.X, cursor.Y, inicioZ + largo)
end

-- Láseres: rayos que se encienden y se apagan (solo matan encendidos)
function Secciones.Laseres(cursor, dif, color)
	local largo = 46
	local ancho = 8
	local inicioZ = cursor.Z + 3
	plataforma(Vector3.new(cursor.X, cursor.Y, inicioZ + largo / 2), Vector3.new(ancho, 1, largo), color, "Pasarela")
	for i = 1, 5 do
		local z = inicioZ + 6 + (i - 1) * 8.5
		local altura = (i % 2 == 0) and 3 or 1.2
		for _, lado in ipairs({ -1, 1 }) do
			crearParte({
				Name = "Emisor",
				Size = Vector3.new(1, 5, 1),
				Position = Vector3.new(cursor.X + lado * (ancho / 2 + 0.5), cursor.Y + 2.5, z),
				Color = Color3.fromRGB(40, 40, 50),
			})
		end
		local laser = crearParte({
			Name = "Laser",
			Size = Vector3.new(ancho, 0.4, 0.4),
			Position = Vector3.new(cursor.X, cursor.Y + altura, z),
			CanCollide = false,
		})
		hacerMortal(laser, Color3.fromRGB(255, 40, 90))
		table.insert(peligrosMoviles, laser)
		local encendido = 1.5 - dif * 0.3
		local apagado = 1.4 - dif * 0.4
		task.spawn(function()
			task.wait(i * 0.45)
			while laser.Parent do
				laser.Transparency = 0
				laser.CanTouch = true
				task.wait(encendido)
				laser.Transparency = 0.9
				laser.CanTouch = false
				task.wait(apagado)
			end
		end)
	end
	crearMoneda(Vector3.new(cursor.X, cursor.Y, inicioZ + largo - 3))
	return Vector3.new(cursor.X, cursor.Y, inicioZ + largo)
end

----------------------------------------------------------------------
-- MUNDOS
-- Al llegar a la meta de un mundo se desbloquea el siguiente.
-- Las etapas se numeran seguidas: Pradera 1-12, Hielo 13-22, Espacio 23-32.
----------------------------------------------------------------------
local MUNDOS = {
	{
		Nombre = "Pradera", Icono = "🌳", Etapas = 12,
		Descripcion = "El obby clásico: saltos, lava y trampas",
		Origen = Vector3.new(0, 20, 0), Dificultad = 0,
		Material = Enum.Material.SmoothPlastic, Gravedad = 196.2, Tono = 0,
		Suelo = COLOR_LAVA, SueloTransparencia = 0,
		Colores = COLORES,
		Orden = { "Saltos", "Lava", "Trampolines", "Giratorio", "Cintas", "Desaparecen", "Moviles", "Escalera", "Pendulos" },
	},
	{
		Nombre = "Hielo", Icono = "❄️", Etapas = 10,
		Descripcion = "Niebla, agua helada y carámbanos que caen",
		Origen = Vector3.new(400, 20, 0), Dificultad = 0.35,
		Material = Enum.Material.Ice, Gravedad = 196.2, Tono = 5,
		Suelo = Color3.fromRGB(90, 200, 255), SueloTransparencia = 0.2,
		Colores = {
			Color3.fromRGB(220, 240, 255), Color3.fromRGB(150, 210, 255), Color3.fromRGB(110, 170, 240),
			Color3.fromRGB(200, 225, 250), Color3.fromRGB(170, 200, 255),
		},
		Orden = { "Saltos", "Carambanos", "Desaparecen", "Cintas", "Giratorio", "Carambanos", "Moviles", "Pendulos", "Escalera", "Carambanos" },
	},
	{
		Nombre = "Espacio", Icono = "🚀", Etapas = 10,
		Descripcion = "Gravedad baja, saltos enormes y láseres",
		Origen = Vector3.new(800, 120, 0), Dificultad = 0.55,
		Material = Enum.Material.Metal, Gravedad = 60, Tono = -3,
		Suelo = Color3.fromRGB(120, 60, 255), SueloTransparencia = 0.6,
		Colores = {
			Color3.fromRGB(120, 80, 255), Color3.fromRGB(0, 220, 255), Color3.fromRGB(255, 70, 200),
			Color3.fromRGB(90, 255, 170), Color3.fromRGB(255, 220, 60),
		},
		Orden = { "Saltos", "Laseres", "Trampolines", "Moviles", "Laseres", "Desaparecen", "Giratorio", "Laseres", "Pendulos", "Saltos" },
	},
}

-- Lista de mundos para la pantalla del jugador (selector de mundos y ambiente)
local carpetaMundos = remotos:FindFirstChild("Mundos") or Instance.new("Folder")
carpetaMundos.Name = "Mundos"
carpetaMundos:ClearAllChildren()
carpetaMundos.Parent = remotos
for i, mundo in ipairs(MUNDOS) do
	local c = Instance.new("Configuration")
	c.Name = tostring(i)
	for _, campo in ipairs({ "Nombre", "Icono", "Etapas", "Descripcion", "Gravedad", "Tono" }) do
		c:SetAttribute(campo, mundo[campo])
	end
	c:SetAttribute("Orden", i)
	c.Parent = carpetaMundos
end

----------------------------------------------------------------------
-- CONSTRUIR LOS MUNDOS
----------------------------------------------------------------------
-- Desactiva otros puntos de aparición (por ejemplo, el de la plantilla Baseplate)
-- para que todos empiecen en la salida del obby y no debajo de la lava.
for _, otro in ipairs(workspace:GetDescendants()) do
	if otro:IsA("SpawnLocation") then
		otro.Enabled = false
	end
end

local alTerminar -- se define más abajo (cronómetro)
local aparecerEnCheckpoint -- se define más abajo (jugadores)
local guardar -- se define más abajo (guardado)

local checkpoints = {}       -- etapa -> plataforma del checkpoint
local puntosAparicion = {}   -- etapa -> dónde reaparecer (la meta de un mundo te lleva al siguiente)
local metaDeMundo = {}       -- etapa -> número de mundo, si esa etapa es una meta
local inicioDeMundo = {}     -- mundo -> etapa con la que se empieza ese mundo
local zonasInicio = {}       -- mundo -> plataforma de inicio
local filasTableros = {}     -- mundo -> filas del tablero de récords
local salidas = {}           -- mundo -> línea de salida
local TOTAL_ETAPAS = 0

local function mundoDeEtapa(e)
	local m = 1
	for i = 2, #MUNDOS do
		if e >= inicioDeMundo[i] then m = i end
	end
	return m
end

local function crearPuesto(origen)
	local puesto = crearParte({
		Name = "PuestoTienda",
		Size = Vector3.new(4, 5, 2),
		Position = origen + Vector3.new(6, 3, -4),
		Color = Color3.fromRGB(255, 190, 0),
		Material = Enum.Material.Neon,
	})
	etiqueta(puesto, "🛒 TIENDA", Color3.fromRGB(255, 240, 150))
	local aviso = Instance.new("ProximityPrompt")
	aviso.ActionText = "Abrir tienda"
	aviso.ObjectText = "Tienda"
	aviso.MaxActivationDistance = 12
	aviso.RequiresLineOfSight = false
	aviso.Parent = puesto
	aviso.Triggered:Connect(function(jugador)
		abrirTienda:FireClient(jugador)
	end)
end

local function crearTablero(origen, mundo)
	local tablero = crearParte({
		Name = "TableroRecords",
		Size = Vector3.new(14, 11, 1),
		CFrame = CFrame.new(origen + Vector3.new(-10, 6, 0)) * CFrame.Angles(0, -math.pi / 2, 0),
		Color = Color3.fromRGB(25, 25, 40),
	})
	local pantalla = Instance.new("SurfaceGui")
	pantalla.Face = Enum.NormalId.Front
	pantalla.CanvasSize = Vector2.new(560, 440)
	pantalla.Parent = tablero
	local orden = Instance.new("UIListLayout")
	orden.SortOrder = Enum.SortOrder.LayoutOrder
	orden.Parent = pantalla
	local filas = {}
	for i = 0, 10 do
		local fila = Instance.new("TextLabel")
		fila.LayoutOrder = i
		fila.Size = UDim2.new(1, 0, 0, 40)
		fila.BackgroundTransparency = 1
		fila.Font = Enum.Font.FredokaOne
		fila.TextScaled = true
		fila.TextColor3 = i == 0 and Color3.fromRGB(255, 215, 0) or Color3.new(1, 1, 1)
		fila.Text = i == 0 and ("🏆 RÉCORDS " .. mundo.Icono .. " " .. mundo.Nombre:upper()) or ""
		fila.Parent = pantalla
		filas[i] = fila
	end
	return filas
end

local function crearCheckpoint(n, cursorAntes, m, numeroEnMundo)
	local mundo = MUNDOS[m]
	local esMeta = numeroEnMundo == mundo.Etapas
	local arriba = Vector3.new(cursorAntes.X, cursorAntes.Y, cursorAntes.Z + 3 + 6)
	local p = plataforma(arriba, Vector3.new(12, 1, 12),
		esMeta and Color3.fromRGB(255, 200, 0) or Color3.fromRGB(60, 220, 90),
		esMeta and ("Meta" .. m) or ("Checkpoint" .. n))
	p.Material = Enum.Material.Neon
	etiqueta(p, esMeta and ("🏁 META " .. mundo.Icono) or ("Etapa " .. numeroEnMundo), Color3.new(1, 1, 1))
	checkpoints[n] = p
	if esMeta then metaDeMundo[n] = m end

	p.Touched:Connect(function(hit)
		local jugador = jugadorDe(hit)
		local stats = jugador and jugador:FindFirstChild("leaderstats")
		if not stats or n <= stats.Etapa.Value then return end
		stats.Etapa.Value = n
		if not esMeta then
			sonido:FireClient(jugador, "Checkpoint")
			notificar:FireClient(jugador, "✅ Checkpoint " .. numeroEnMundo .. " de " .. (mundo.Etapas - 1)
				.. " · " .. mundo.Icono .. " " .. mundo.Nombre)
			return
		end

		local premio = CONFIG.MONEDAS_POR_META * m * multiplicador(jugador)
		stats.Monedas.Value += premio
		sonido:FireClient(jugador, "Meta")
		local tiempoTexto = alTerminar(jugador, m)
		local texto = "🏆 ¡Superaste " .. mundo.Icono .. " " .. mundo.Nombre .. "! +" .. premio .. " monedas"
			.. (tiempoTexto and ("\n" .. tiempoTexto) or "")
		local siguiente = MUNDOS[m + 1]
		if siguiente then
			if (jugador:GetAttribute("MundoMax") or 1) < m + 1 then
				jugador:SetAttribute("MundoMax", m + 1)
				stats.Mundo.Value = m + 1
				task.delay(1.5, function() sonido:FireClient(jugador, "Mundo") end)
			end
			texto ..= "\n🌍 Siguiente: " .. siguiente.Icono .. " " .. siguiente.Nombre
			-- Te lleva al siguiente mundo después de celebrar un poco
			task.delay(3, function()
				if stats.Etapa.Value == n and jugador.Character then
					aparecerEnCheckpoint(jugador, jugador.Character)
				end
			end)
		else
			texto ..= "\n🌟 ¡Completaste TODOS los mundos!"
		end
		notificar:FireClient(jugador, texto, true)
		task.spawn(guardar, jugador)
		for _, otro in ipairs(Players:GetPlayers()) do
			if otro ~= jugador then
				notificar:FireClient(otro, "🎉 " .. jugador.DisplayName .. " superó " .. mundo.Icono .. " " .. mundo.Nombre)
			end
		end
	end)
	return Vector3.new(arriba.X, arriba.Y, arriba.Z + 6)
end

for m, mundo in ipairs(MUNDOS) do
	estilo.material = mundo.Material
	estilo.escalaHueco = mundo.Gravedad < 150 and 1.6 or 1
	estilo.fuerzaTrampolin = math.sqrt(2 * mundo.Gravedad * 23)
	inicioDeMundo[m] = TOTAL_ETAPAS
	estilo.centroX = mundo.Origen.X
	local origen = mundo.Origen

	-- Plataforma de inicio (en el primer mundo es donde aparece todo el mundo)
	local zona
	if m == 1 then
		zona = Instance.new("SpawnLocation")
		zona.Duration = 0
		zona.Neutral = true
	else
		zona = Instance.new("Part")
	end
	zona.Name = "Inicio" .. mundo.Nombre
	zona.Anchored = true
	zona.Size = Vector3.new(16, 1, 16)
	zona.CFrame = CFrame.new(origen) * CFrame.Angles(0, math.pi, 0) -- mirando hacia +Z
	zona.Color = Color3.fromRGB(255, 255, 255)
	zona.Material = Enum.Material.SmoothPlastic
	zona.TopSurface = Enum.SurfaceType.Smooth
	zona.Parent = mapa
	etiqueta(zona, m == 1 and "¡OBBY AVENTURA!" or (mundo.Icono .. " MUNDO " .. m .. ": " .. mundo.Nombre:upper()),
		Color3.fromRGB(255, 220, 60))
	zonasInicio[m] = zona

	crearPuesto(origen)
	filasTableros[m] = crearTablero(origen, mundo)

	-- Suelo mortal para quien se caiga (lava, agua helada o vacío espacial)
	local suelo = crearParte({
		Name = "SueloMortal",
		Size = Vector3.new(400, 2, 2048),
		Position = Vector3.new(origen.X, origen.Y - 14, origen.Z + 600),
		CanCollide = true,
		Transparency = mundo.SueloTransparencia,
	})
	hacerMortal(suelo, mundo.Suelo)

	-- Línea de SALIDA: al cruzarla desde el inicio del mundo arranca el cronómetro
	local linea = crearParte({
		Name = "LineaSalida",
		Size = Vector3.new(16, 6, 1),
		Position = origen + Vector3.new(0, 3.5, 7.5),
		Color = Color3.fromRGB(60, 255, 120),
		Material = Enum.Material.Neon,
		Transparency = 0.8,
		CanCollide = false,
	})
	etiqueta(linea, "SALIDA ⏱️", Color3.fromRGB(150, 255, 170))
	salidas[m] = linea

	local cursor = origen + Vector3.new(0, 0.5, 8)
	for e = 1, mundo.Etapas do
		TOTAL_ETAPAS += 1
		local avance = (e - 1) / math.max(1, mundo.Etapas - 1)
		local dif = mundo.Dificultad + (1 - mundo.Dificultad) * avance
		local color = mundo.Colores[(e - 1) % #mundo.Colores + 1]
		local nombre = mundo.Orden[(e - 1) % #mundo.Orden + 1]
		cursor = Secciones[nombre](cursor, dif, color, TOTAL_ETAPAS)
		cursor = crearCheckpoint(TOTAL_ETAPAS, cursor, m, e)
	end
end
estilo.material = Enum.Material.SmoothPlastic

-- La meta de un mundo (menos el último) te hace reaparecer en el inicio del siguiente
for etapa, m in pairs(metaDeMundo) do
	if MUNDOS[m + 1] then puntosAparicion[etapa] = zonasInicio[m + 1] end
end

-- Animaciones (barras, péndulos y monedas)
local tiempo = 0
RunService.Heartbeat:Connect(function(dt)
	tiempo += dt
	for _, g in ipairs(giratorios) do
		g.parte.CFrame = CFrame.new(g.centro) * CFrame.Angles(0, tiempo * g.velocidad, 0)
	end
	for _, p in ipairs(pendulos) do
		local giro = p.pivote * CFrame.Angles(0, 0, math.sin(tiempo * p.velocidad + p.fase) * p.amplitud)
		p.brazo.CFrame = giro * CFrame.new(0, -p.largo / 2, 0)
		p.hacha.CFrame = giro * CFrame.new(0, -p.largo, 0)
	end
	local flotar = Vector3.new(0, math.sin(tiempo * 3) * 0.3, 0)
	for _, m in ipairs(monedas) do
		m.parte.CFrame = CFrame.new(m.base + flotar) * CFrame.Angles(0, tiempo * 2, 0)
	end
end)

-- Refuerzo: los peligros que se mueven matan aunque el evento Touched no se dispare
-- (los láseres apagados tienen CanTouch = false y no cuentan)
local filtro = OverlapParams.new()
filtro.FilterType = Enum.RaycastFilterType.Exclude
filtro.FilterDescendantsInstances = { mapa }
task.spawn(function()
	while true do
		task.wait(0.1)
		for _, peligro in ipairs(peligrosMoviles) do
			if peligro.CanTouch then
				for _, tocada in ipairs(workspace:GetPartsInPart(peligro, filtro)) do
					local hum = humanoideDe(tocada)
					if hum then hum.Health = 0 end
				end
			end
		end
	end
end)

----------------------------------------------------------------------
-- JUGADORES: puntos, aparición en checkpoint y guardado
----------------------------------------------------------------------
local almacen = nil
if CONFIG.GUARDAR_PROGRESO then
	local ok, res = pcall(function()
		return DataStoreService:GetDataStore("ObbyAventura_v1")
	end)
	if ok then
		almacen = res
	else
		warn("Guardado desactivado (activa 'Enable Studio Access to API Services'): ", res)
	end
end

local cargados = {} -- solo guardamos si cargamos bien, para no borrar progreso

----------------------------------------------------------------------
-- CRONÓMETRO Y RÉCORDS (uno por mundo)
-- Se usa workspace:GetServerTimeNow() para que el reloj del servidor
-- y el de la pantalla del jugador marquen lo mismo.
----------------------------------------------------------------------
local function formatearTiempo(t)
	local minutos = math.floor(t / 60)
	return string.format("%d:%05.2f", minutos, t - minutos * 60)
end

local tablasGlobales = {} -- mundo -> OrderedDataStore con los mejores tiempos (en milisegundos)
local recordsSesion = {}  -- mundo -> { userId -> { Nombre, Tiempo } } (respaldo si no hay guardado)
for m = 1, #MUNDOS do
	recordsSesion[m] = {}
	if almacen then
		local ok, res = pcall(function()
			-- el primer mundo conserva el nombre de antes para no perder récords
			return DataStoreService:GetOrderedDataStore(m == 1 and "ObbyRecords_v1" or ("ObbyRecords_v1_M" .. m))
		end)
		if ok then tablasGlobales[m] = res end
	end
end

local nombres = {}
local function nombreDe(userId)
	if nombres[userId] then return nombres[userId] end
	local enJuego = Players:GetPlayerByUserId(userId)
	if enJuego then return enJuego.DisplayName end
	local ok, nombre = pcall(function()
		return Players:GetNameFromUserIdAsync(userId)
	end)
	nombres[userId] = ok and nombre or ("Jugador " .. userId)
	return nombres[userId]
end

local function obtenerTop(m)
	if tablasGlobales[m] then
		local ok, pagina = pcall(function()
			return tablasGlobales[m]:GetSortedAsync(true, 10):GetCurrentPage()
		end)
		if ok then
			local lista = {}
			for _, e in ipairs(pagina) do
				table.insert(lista, { Nombre = nombreDe(tonumber(e.key)), Tiempo = e.value / 1000 })
			end
			return lista
		end
	end
	local lista = {}
	for _, r in pairs(recordsSesion[m]) do table.insert(lista, r) end
	table.sort(lista, function(a, b) return a.Tiempo < b.Tiempo end)
	return lista
end

local MEDALLAS = { "🥇", "🥈", "🥉" }
local function refrescarTablero(m)
	local top = obtenerTop(m)
	local filas = filasTableros[m]
	for i = 1, 10 do
		local r = top[i]
		filas[i].Text = r and string.format("%s %d. %s   %s",
			MEDALLAS[i] or "", i, r.Nombre, formatearTiempo(r.Tiempo)) or ""
	end
	if #top == 0 then
		filas[1].Text = "¡Sé el primero en llegar a la meta!"
	end
end

local function registrarRecord(jugador, m, t)
	recordsSesion[m][jugador.UserId] = { Nombre = jugador.DisplayName, Tiempo = t }
	if tablasGlobales[m] then
		local ms = math.floor(t * 1000)
		local ok, err = pcall(function()
			tablasGlobales[m]:UpdateAsync(tostring(jugador.UserId), function(anterior)
				if anterior and anterior <= ms then return nil end
				return ms
			end)
		end)
		if not ok then warn("No se pudo guardar el récord: " .. tostring(err)) end
	end
	refrescarTablero(m)
end

-- Devuelve el texto del tiempo para el aviso de la meta (o nil si no corría el reloj en ese mundo)
alTerminar = function(jugador, m)
	local inicioCarrera = jugador:GetAttribute("InicioCarrera")
	if not inicioCarrera or jugador:GetAttribute("MundoCarrera") ~= m then return nil end
	local t = workspace:GetServerTimeNow() - inicioCarrera
	jugador:SetAttribute("InicioCarrera", nil)
	jugador:SetAttribute("TiempoFinal", t)

	local clave = "MejorTiempo_" .. m
	local mejor = jugador:GetAttribute(clave)
	if mejor and t >= mejor then
		return "⏱️ Tiempo: " .. formatearTiempo(t) .. " (récord: " .. formatearTiempo(mejor) .. ")"
	end
	jugador:SetAttribute(clave, t)
	task.spawn(registrarRecord, jugador, m, t)
	sonido:FireClient(jugador, "Record")
	return "🥇 ¡Nuevo récord! " .. formatearTiempo(t)
end

for m, linea in ipairs(salidas) do
	linea.Touched:Connect(function(hit)
		local jugador = jugadorDe(hit)
		local stats = jugador and jugador:FindFirstChild("leaderstats")
		if not stats or stats.Etapa.Value ~= inicioDeMundo[m] or jugador:GetAttribute("InicioCarrera") then return end
		jugador:SetAttribute("TiempoFinal", nil)
		jugador:SetAttribute("MundoCarrera", m)
		jugador:SetAttribute("InicioCarrera", workspace:GetServerTimeNow())
		sonido:FireClient(jugador, "Salida")
	end)
end

task.spawn(function()
	while true do
		for m = 1, #MUNDOS do
			task.spawn(refrescarTablero, m)
		end
		task.wait(60)
	end
end)

function guardar(jugador) -- (declarada arriba como local)
	if not almacen or not cargados[jugador] then return end
	local stats = jugador:FindFirstChild("leaderstats")
	if not stats then return end
	local inventario = {}
	local inv = jugador:FindFirstChild("Inventario")
	if inv then
		for _, v in ipairs(inv:GetChildren()) do
			inventario[v.Name] = v.Value
		end
	end
	local tiempos = {}
	for m = 1, #MUNDOS do
		tiempos[tostring(m)] = jugador:GetAttribute("MejorTiempo_" .. m)
	end
	local datos = {
		Etapa = stats.Etapa.Value,
		Monedas = stats.Monedas.Value,
		Inventario = inventario,
		MundoMax = jugador:GetAttribute("MundoMax") or 1,
		MejoresTiempos = tiempos,
	}
	local ok, err = pcall(function()
		almacen:SetAsync("Jugador_" .. jugador.UserId, datos)
	end)
	if not ok then warn("No se pudo guardar a " .. jugador.Name .. ": " .. tostring(err)) end
end

-- Inventario: un BoolValue por artículo comprado (Value = está equipado)
local function equipado(jugador, id)
	local inv = jugador:FindFirstChild("Inventario")
	local v = inv and inv:FindFirstChild(id)
	return v ~= nil and v.Value
end

local function aplicarEfectos(jugador)
	local personaje = jugador.Character
	local hum = personaje and personaje:FindFirstChildOfClass("Humanoid")
	local raiz = personaje and personaje:FindFirstChild("HumanoidRootPart")
	if not hum or not raiz then return end

	hum.WalkSpeed = equipado(jugador, "Velocidad") and 24 or 16
	hum.UseJumpPower = false
	hum.JumpHeight = equipado(jugador, "SuperSalto") and 11 or 7.2

	-- Rastro arcoíris
	local rastro = raiz:FindFirstChild("TiendaRastro")
	if equipado(jugador, "Rastro") and not rastro then
		local a0 = Instance.new("Attachment")
		a0.Name = "TiendaA0"
		a0.Position = Vector3.new(0, 1, 0)
		a0.Parent = raiz
		local a1 = Instance.new("Attachment")
		a1.Name = "TiendaA1"
		a1.Position = Vector3.new(0, -1, 0)
		a1.Parent = raiz
		local t = Instance.new("Trail")
		t.Name = "TiendaRastro"
		t.Attachment0 = a0
		t.Attachment1 = a1
		t.Lifetime = 0.6
		t.LightEmission = 0.6
		t.Transparency = NumberSequence.new(0.1, 1)
		t.Color = ColorSequence.new({
			ColorSequenceKeypoint.new(0, Color3.fromRGB(255, 60, 60)),
			ColorSequenceKeypoint.new(0.25, Color3.fromRGB(255, 200, 0)),
			ColorSequenceKeypoint.new(0.5, Color3.fromRGB(60, 220, 90)),
			ColorSequenceKeypoint.new(0.75, Color3.fromRGB(0, 170, 255)),
			ColorSequenceKeypoint.new(1, Color3.fromRGB(170, 85, 255)),
		})
		t.Parent = raiz
	elseif not equipado(jugador, "Rastro") and rastro then
		rastro:Destroy()
		for _, nombre in ipairs({ "TiendaA0", "TiendaA1" }) do
			local a = raiz:FindFirstChild(nombre)
			if a then a:Destroy() end
		end
	end

	-- VIP: etiqueta sobre la cabeza y brillo dorado
	if jugador:GetAttribute("Pase_VIP") then
		local cabeza = personaje:FindFirstChild("Head")
		if cabeza and not cabeza:FindFirstChild("EtiquetaVIP") then
			local bb = Instance.new("BillboardGui")
			bb.Name = "EtiquetaVIP"
			bb.Size = UDim2.fromOffset(100, 30)
			bb.StudsOffset = Vector3.new(0, 2.6, 0)
			bb.MaxDistance = 80
			bb.Parent = cabeza
			local t = Instance.new("TextLabel")
			t.Size = UDim2.fromScale(1, 1)
			t.BackgroundTransparency = 1
			t.Text = "⭐ VIP"
			t.TextScaled = true
			t.Font = Enum.Font.FredokaOne
			t.TextColor3 = Color3.fromRGB(255, 215, 0)
			t.TextStrokeTransparency = 0.3
			t.Parent = bb
		end
		if not raiz:FindFirstChild("BrilloVIP") then
			local brillo = Instance.new("Sparkles")
			brillo.Name = "BrilloVIP"
			brillo.SparkleColor = Color3.fromRGB(255, 215, 0)
			brillo.Parent = raiz
		end
	end

	-- Aura brillante
	local luz = raiz:FindFirstChild("TiendaLuz")
	if equipado(jugador, "Luz") and not luz then
		luz = Instance.new("PointLight")
		luz.Name = "TiendaLuz"
		luz.Color = Color3.fromRGB(120, 220, 255)
		luz.Brightness = 3
		luz.Range = 12
		luz.Parent = raiz
	elseif not equipado(jugador, "Luz") and luz then
		luz:Destroy()
	end
end

-- Activa un pase que el jugador tiene (al entrar o al comprarlo)
local function activarPase(jugador, pase)
	jugador:SetAttribute("Pase_" .. pase.Id, true)
	if pase.Id == "PackTienda" then
		local inv = jugador:FindFirstChild("Inventario")
		if inv then
			for _, art in ipairs(ARTICULOS) do
				if not inv:FindFirstChild(art.Id) then
					local v = Instance.new("BoolValue")
					v.Name = art.Id
					v.Value = false -- comprado pero sin equipar
					v.Parent = inv
				end
			end
		end
	end
	aplicarEfectos(jugador)
end

function aparecerEnCheckpoint(jugador, personaje) -- (declarada arriba como local)
	local stats = jugador:FindFirstChild("leaderstats")
	if not stats then return end
	local e = stats.Etapa.Value
	local cp = puntosAparicion[e] or checkpoints[e]
	if not cp then return end
	personaje:WaitForChild("HumanoidRootPart")
	task.wait() -- deja que Roblox lo coloque primero
	local pos = cp.Position + Vector3.new(0, 4, 0)
	personaje:PivotTo(CFrame.lookAt(pos, pos + Vector3.zAxis))
end

-- Atributos que la pantalla del jugador necesita saber (mundo, si está en la salida...)
local function actualizarEstado(jugador)
	local stats = jugador:FindFirstChild("leaderstats")
	if not stats then return end
	local e = stats.Etapa.Value
	local m = mundoDeEtapa(e)
	jugador:SetAttribute("MundoActual", m)
	jugador:SetAttribute("EnInicio", e == inicioDeMundo[m])
	local siguiente = e + 1
	jugador:SetAttribute("PuedeSaltar", siguiente <= TOTAL_ETAPAS and not metaDeMundo[siguiente])
end

local function alEntrar(jugador)
	local stats = Instance.new("Folder")
	stats.Name = "leaderstats"
	local etapa = Instance.new("IntValue")
	etapa.Name = "Etapa"
	etapa.Parent = stats
	local monedasValor = Instance.new("IntValue")
	monedasValor.Name = "Monedas"
	monedasValor.Parent = stats
	local mundoValor = Instance.new("IntValue")
	mundoValor.Name = "Mundo" -- el mundo más alto que ha desbloqueado
	mundoValor.Value = 1
	mundoValor.Parent = stats
	stats.Parent = jugador
	jugador:SetAttribute("MundoMax", 1)
	etapa.Changed:Connect(function() actualizarEstado(jugador) end)
	local inventario = Instance.new("Folder")
	inventario.Name = "Inventario"
	inventario.Parent = jugador

	jugador.CharacterAdded:Connect(function(personaje)
		personaje:WaitForChild("Humanoid")
		aparecerEnCheckpoint(jugador, personaje)
		aplicarEfectos(jugador)
	end)

	if almacen then
		local ok, datos = pcall(function()
			return almacen:GetAsync("Jugador_" .. jugador.UserId)
		end)
		if ok then
			cargados[jugador] = true
			if type(datos) == "table" then
				etapa.Value = math.clamp(tonumber(datos.Etapa) or 0, 0, TOTAL_ETAPAS)
				monedasValor.Value = tonumber(datos.Monedas) or 0
				local mundoMax = math.clamp(tonumber(datos.MundoMax) or 1, 1, #MUNDOS)
				mundoMax = math.max(mundoMax, mundoDeEtapa(etapa.Value))
				jugador:SetAttribute("MundoMax", mundoMax)
				mundoValor.Value = mundoMax
				-- Récords por mundo (las partidas viejas guardaban solo "MejorTiempo" del primer mundo)
				local tiempos = type(datos.MejoresTiempos) == "table" and datos.MejoresTiempos
					or { ["1"] = datos.MejorTiempo }
				for m = 1, #MUNDOS do
					local mejor = tonumber(tiempos[tostring(m)])
					if mejor and mejor > 0 then
						jugador:SetAttribute("MejorTiempo_" .. m, mejor)
						recordsSesion[m][jugador.UserId] = { Nombre = jugador.DisplayName, Tiempo = mejor }
					end
				end
				if type(datos.Inventario) == "table" then
					for id, estaPuesto in pairs(datos.Inventario) do
						if ARTICULO_POR_ID[id] then
							local v = Instance.new("BoolValue")
							v.Name = id
							v.Value = estaPuesto == true
							v.Parent = inventario
						end
					end
				end
			end
		else
			warn("No se pudo cargar a " .. jugador.Name .. ": " .. tostring(datos))
		end
	end

	-- Pases de juego que ya tiene
	for _, pase in ipairs(PASES) do
		if pase.Tipo == "Pase" and pase.RobloxId ~= 0 then
			local ok, tiene = pcall(function()
				return MarketplaceService:UserOwnsGamePassAsync(jugador.UserId, pase.RobloxId)
			end)
			if ok and tiene then activarPase(jugador, pase) end
		end
	end

	actualizarEstado(jugador)
	if jugador.Character then
		aparecerEnCheckpoint(jugador, jugador.Character)
		aplicarEfectos(jugador)
	end
end

Players.PlayerAdded:Connect(alEntrar)
for _, j in ipairs(Players:GetPlayers()) do
	task.spawn(alEntrar, j)
end

Players.PlayerRemoving:Connect(function(jugador)
	guardar(jugador)
	cargados[jugador] = nil
end)

game:BindToClose(function()
	for _, j in ipairs(Players:GetPlayers()) do
		guardar(j)
	end
end)

-- Llevar a un jugador al inicio de un mundo (botón "Volver al inicio" y selector de mundos)
local ultimoViaje = {}
local function llevarAMundo(jugador, m)
	local ahora = os.clock()
	if ultimoViaje[jugador] and ahora - ultimoViaje[jugador] < 2 then return end
	ultimoViaje[jugador] = ahora
	local stats = jugador:FindFirstChild("leaderstats")
	if not stats then return end
	stats.Etapa.Value = inicioDeMundo[m]
	jugador:SetAttribute("InicioCarrera", nil)
	jugador:SetAttribute("TiempoFinal", nil)
	jugador:LoadCharacter()
end

-- "Volver al inicio": al principio del mundo en el que está
reiniciar.OnServerEvent:Connect(function(jugador)
	local stats = jugador:FindFirstChild("leaderstats")
	if stats then llevarAMundo(jugador, mundoDeEtapa(stats.Etapa.Value)) end
end)

-- Selector de mundos: solo a mundos ya desbloqueados
irAMundo.OnServerEvent:Connect(function(jugador, m)
	if type(m) ~= "number" or m % 1 ~= 0 or m < 1 or m > (jugador:GetAttribute("MundoMax") or 1) then return end
	llevarAMundo(jugador, m)
	notificar:FireClient(jugador, MUNDOS[m].Icono .. " Mundo " .. m .. ": " .. MUNDOS[m].Nombre)
end)

Players.PlayerRemoving:Connect(function(jugador)
	ultimoViaje[jugador] = nil
end)

-- Tienda: comprar y equipar (el servidor comprueba todo, nunca se fía del cliente)
comprar.OnServerEvent:Connect(function(jugador, id)
	local articulo = type(id) == "string" and ARTICULO_POR_ID[id]
	local stats = jugador:FindFirstChild("leaderstats")
	local inv = jugador:FindFirstChild("Inventario")
	if not articulo or not stats or not inv or inv:FindFirstChild(id) then return end
	local faltan = articulo.Precio - stats.Monedas.Value
	if faltan > 0 then
		sonido:FireClient(jugador, "Error")
		notificar:FireClient(jugador, "🪙 Te faltan " .. faltan .. " monedas")
		return
	end
	stats.Monedas.Value -= articulo.Precio
	local v = Instance.new("BoolValue")
	v.Name = id
	v.Value = true
	v.Parent = inv
	aplicarEfectos(jugador)
	sonido:FireClient(jugador, "Compra")
	notificar:FireClient(jugador, "🛍️ ¡Compraste " .. articulo.Nombre .. "!", true)
	task.spawn(guardar, jugador)
end)

equipar.OnServerEvent:Connect(function(jugador, id)
	local inv = jugador:FindFirstChild("Inventario")
	local v = type(id) == "string" and inv and inv:FindFirstChild(id)
	if not v then return end
	v.Value = not v.Value
	aplicarEfectos(jugador)
end)

-- Compra de un pase de juego (la ventana de compra la abre la pantalla del jugador)
MarketplaceService.PromptGamePassPurchaseFinished:Connect(function(jugador, idRoblox, comprado)
	local pase = PASE_POR_ROBLOX_ID[idRoblox]
	if not comprado or not pase or pase.Tipo ~= "Pase" then return end
	activarPase(jugador, pase)
	sonido:FireClient(jugador, "Compra")
	notificar:FireClient(jugador, pase.Icono .. " ¡Ya tienes " .. pase.Nombre .. "! Gracias por tu apoyo", true)
end)

-- Compra de un producto (se puede comprar muchas veces). Roblox llama a esta
-- función y solo cobra de verdad cuando devolvemos PurchaseGranted.
MarketplaceService.ProcessReceipt = function(recibo)
	local jugador = Players:GetPlayerByUserId(recibo.PlayerId)
	local pase = PASE_POR_ROBLOX_ID[recibo.ProductId]
	local stats = jugador and jugador:FindFirstChild("leaderstats")
	-- No se puede saltar directamente a la meta de un mundo (la pantalla ya lo impide)
	if not stats or not pase or pase.Id ~= "SaltarEtapa" or not jugador:GetAttribute("PuedeSaltar") then
		return Enum.ProductPurchaseDecision.NotProcessedYet
	end
	stats.Etapa.Value += 1
	-- Saltar una etapa no cuenta para los récords
	jugador:SetAttribute("InicioCarrera", nil)
	jugador:SetAttribute("TiempoFinal", nil)
	if jugador.Character then
		task.spawn(aparecerEnCheckpoint, jugador, jugador.Character)
	end
	sonido:FireClient(jugador, "Compra")
	notificar:FireClient(jugador, "⏭️ ¡Saltaste al siguiente checkpoint!", true)
	task.spawn(guardar, jugador)
	return Enum.ProductPurchaseDecision.PurchaseGranted
end

print("✅ Obby Aventura construido: " .. #MUNDOS .. " mundos y " .. TOTAL_ETAPAS .. " etapas")
