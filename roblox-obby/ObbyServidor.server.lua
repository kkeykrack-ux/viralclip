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
	ETAPAS = 12,               -- cuántas etapas tiene el obby
	SEMILLA = 2026,            -- cambia el número para generar otro mapa
	MONEDAS_POR_META = 25,     -- premio por terminar el obby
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
carpetaPases:SetAttribute("Etapas", CONFIG.ETAPAS)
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

-- Crea una plataforma cuya superficie superior queda en "arriba" (Vector3)
local function plataforma(arriba, tamano, color, nombre)
	return crearParte({
		Name = nombre or "Plataforma",
		Size = tamano,
		Position = arriba - Vector3.new(0, tamano.Y / 2, 0),
		Color = color,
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

local function hacerMortal(parte)
	parte.Material = Enum.Material.Neon
	parte.Color = COLOR_LAVA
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
		local hueco = 4 + dif * 4 + rng:NextNumber(0, 1)
		local lado = 6 - dif * 2.5
		local x = math.clamp(pos.X + rng:NextNumber(-4, 4), -12, 12)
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
		local hueco = 3 + dif * 2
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
		t:SetAttribute("Fuerza", 95) -- velocidad hacia arriba (95 ≈ 23 studs de altura)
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

local ORDEN = {
	"Saltos", "Lava", "Trampolines", "Giratorio", "Cintas",
	"Desaparecen", "Moviles", "Escalera", "Pendulos",
}

----------------------------------------------------------------------
-- CONSTRUIR EL MAPA
----------------------------------------------------------------------
-- Desactiva otros puntos de aparición (por ejemplo, el de la plantilla Baseplate)
-- para que todos empiecen en la salida del obby y no debajo de la lava.
for _, otro in ipairs(workspace:GetDescendants()) do
	if otro:IsA("SpawnLocation") then
		otro.Enabled = false
	end
end

local inicio = Vector3.new(0, 20, 0)
local spawn = Instance.new("SpawnLocation")
spawn.Name = "Inicio"
spawn.Anchored = true
spawn.Size = Vector3.new(16, 1, 16)
spawn.CFrame = CFrame.new(inicio) * CFrame.Angles(0, math.pi, 0) -- mirando hacia +Z
spawn.Duration = 0
spawn.Neutral = true
spawn.Color = Color3.fromRGB(255, 255, 255)
spawn.Material = Enum.Material.SmoothPlastic
spawn.Parent = mapa
etiqueta(spawn, "¡OBBY AVENTURA!", Color3.fromRGB(255, 220, 60))

-- Puesto de la tienda en la zona de inicio
local puesto = crearParte({
	Name = "PuestoTienda",
	Size = Vector3.new(4, 5, 2),
	Position = inicio + Vector3.new(6, 3, -4),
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

-- Suelo de lava para quien se caiga
hacerMortal(crearParte({
	Name = "LavaInferior",
	Size = Vector3.new(2048, 2, 2048),
	Position = Vector3.new(0, 6, 400),
	CanCollide = true,
}))

-- Línea de SALIDA: al cruzarla desde la etapa 0 arranca el cronómetro
local lineaSalida = crearParte({
	Name = "LineaSalida",
	Size = Vector3.new(16, 6, 1),
	Position = inicio + Vector3.new(0, 3.5, 7.5),
	Color = Color3.fromRGB(60, 255, 120),
	Material = Enum.Material.Neon,
	Transparency = 0.8,
	CanCollide = false,
})
etiqueta(lineaSalida, "SALIDA ⏱️", Color3.fromRGB(150, 255, 170))

-- Tablero de récords (los 10 mejores tiempos), a un lado de la salida
local tablero = crearParte({
	Name = "TableroRecords",
	Size = Vector3.new(14, 11, 1),
	CFrame = CFrame.new(inicio + Vector3.new(-10, 6, 0)) * CFrame.Angles(0, -math.pi / 2, 0),
	Color = Color3.fromRGB(25, 25, 40),
})
local pantallaTablero = Instance.new("SurfaceGui")
pantallaTablero.Face = Enum.NormalId.Front
pantallaTablero.CanvasSize = Vector2.new(560, 440)
pantallaTablero.Parent = tablero
local listaTablero = Instance.new("UIListLayout")
listaTablero.SortOrder = Enum.SortOrder.LayoutOrder
listaTablero.Parent = pantallaTablero
local filasTablero = {}
for i = 0, 10 do
	local fila = Instance.new("TextLabel")
	fila.LayoutOrder = i
	fila.Size = UDim2.new(1, 0, 0, 40)
	fila.BackgroundTransparency = 1
	fila.Font = Enum.Font.FredokaOne
	fila.TextScaled = true
	fila.TextColor3 = i == 0 and Color3.fromRGB(255, 215, 0) or Color3.new(1, 1, 1)
	fila.Text = i == 0 and "🏆 MEJORES TIEMPOS" or ""
	fila.Parent = pantallaTablero
	filasTablero[i] = fila
end

local alTerminar -- se define más abajo (cronómetro)

local checkpoints = {} -- checkpoints[n] = parte
local cursor = inicio + Vector3.new(0, 0.5, 8)

local function crearCheckpoint(n, cursorAntes, esMeta)
	local arriba = Vector3.new(cursorAntes.X, cursorAntes.Y, cursorAntes.Z + 3 + 6)
	local p = plataforma(arriba, Vector3.new(12, 1, 12),
		esMeta and Color3.fromRGB(255, 200, 0) or Color3.fromRGB(60, 220, 90),
		esMeta and "Meta" or ("Checkpoint" .. n))
	p.Material = Enum.Material.Neon
	etiqueta(p, esMeta and "🏁 META" or ("Etapa " .. n), Color3.new(1, 1, 1))
	checkpoints[n] = p

	p.Touched:Connect(function(hit)
		local jugador = jugadorDe(hit)
		local stats = jugador and jugador:FindFirstChild("leaderstats")
		if not stats or n <= stats.Etapa.Value then return end
		stats.Etapa.Value = n
		if esMeta then
			local premio = CONFIG.MONEDAS_POR_META * multiplicador(jugador)
			stats.Monedas.Value += premio
			sonido:FireClient(jugador, "Meta")
			local tiempoTexto = alTerminar(jugador)
			notificar:FireClient(jugador, "🏆 ¡Completaste el obby! +" .. premio .. " monedas"
				.. (tiempoTexto and ("\n" .. tiempoTexto) or ""), true)
			for _, otro in ipairs(Players:GetPlayers()) do
				if otro ~= jugador then
					notificar:FireClient(otro, "🎉 " .. jugador.DisplayName .. " completó el obby")
				end
			end
		else
			sonido:FireClient(jugador, "Checkpoint")
			notificar:FireClient(jugador, "✅ Checkpoint " .. n .. " de " .. (CONFIG.ETAPAS - 1))
		end
	end)
	return Vector3.new(arriba.X, arriba.Y, arriba.Z + 6)
end

for etapa = 1, CONFIG.ETAPAS do
	local dif = (etapa - 1) / math.max(1, CONFIG.ETAPAS - 1)
	local color = COLORES[(etapa - 1) % #COLORES + 1]
	local nombre = ORDEN[(etapa - 1) % #ORDEN + 1]
	cursor = Secciones[nombre](cursor, dif, color, etapa)
	cursor = crearCheckpoint(etapa, cursor, etapa == CONFIG.ETAPAS)
end

-- Animaciones (barras y monedas)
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

-- Refuerzo: las barras giratorias y los péndulos matan aunque el evento Touched no se dispare
local filtro = OverlapParams.new()
filtro.FilterType = Enum.RaycastFilterType.Exclude
filtro.FilterDescendantsInstances = { mapa }
task.spawn(function()
	while true do
		task.wait(0.1)
		for _, peligro in ipairs(peligrosMoviles) do
			for _, tocada in ipairs(workspace:GetPartsInPart(peligro, filtro)) do
				local hum = humanoideDe(tocada)
				if hum then hum.Health = 0 end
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
local guardar -- se define más abajo

----------------------------------------------------------------------
-- CRONÓMETRO Y RÉCORDS
-- Se usa workspace:GetServerTimeNow() para que el reloj del servidor
-- y el de la pantalla del jugador marquen lo mismo.
----------------------------------------------------------------------
local function formatearTiempo(t)
	local minutos = math.floor(t / 60)
	return string.format("%d:%05.2f", minutos, t - minutos * 60)
end

local tablaGlobal = nil -- OrderedDataStore con los mejores tiempos (en milisegundos)
if almacen then
	local ok, res = pcall(function()
		return DataStoreService:GetOrderedDataStore("ObbyRecords_v1")
	end)
	if ok then tablaGlobal = res end
end

local recordsSesion = {} -- respaldo si no hay guardado: userId -> { Nombre, Tiempo }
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

local function obtenerTop()
	if tablaGlobal then
		local ok, pagina = pcall(function()
			return tablaGlobal:GetSortedAsync(true, 10):GetCurrentPage()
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
	for _, r in pairs(recordsSesion) do table.insert(lista, r) end
	table.sort(lista, function(a, b) return a.Tiempo < b.Tiempo end)
	return lista
end

local MEDALLAS = { "🥇", "🥈", "🥉" }
local function refrescarTablero()
	local top = obtenerTop()
	for i = 1, 10 do
		local r = top[i]
		filasTablero[i].Text = r and string.format("%s %d. %s   %s",
			MEDALLAS[i] or "", i, r.Nombre, formatearTiempo(r.Tiempo)) or ""
	end
	if #top == 0 then
		filasTablero[1].Text = "¡Sé el primero en llegar a la meta!"
	end
end

local function registrarRecord(jugador, t)
	recordsSesion[jugador.UserId] = { Nombre = jugador.DisplayName, Tiempo = t }
	if tablaGlobal then
		local ms = math.floor(t * 1000)
		local ok, err = pcall(function()
			tablaGlobal:UpdateAsync(tostring(jugador.UserId), function(anterior)
				if anterior and anterior <= ms then return nil end
				return ms
			end)
		end)
		if not ok then warn("No se pudo guardar el récord: " .. tostring(err)) end
	end
	refrescarTablero()
end

-- Devuelve el texto del tiempo para el aviso de la meta (o nil si no corría el reloj)
alTerminar = function(jugador)
	local inicioCarrera = jugador:GetAttribute("InicioCarrera")
	if not inicioCarrera then return nil end
	local t = workspace:GetServerTimeNow() - inicioCarrera
	jugador:SetAttribute("InicioCarrera", nil)
	jugador:SetAttribute("TiempoFinal", t)

	local mejor = jugador:GetAttribute("MejorTiempo")
	if mejor and t >= mejor then
		return "⏱️ Tiempo: " .. formatearTiempo(t) .. " (récord: " .. formatearTiempo(mejor) .. ")"
	end
	jugador:SetAttribute("MejorTiempo", t)
	local stats = jugador:FindFirstChild("leaderstats")
	if stats then stats["Récord"].Value = formatearTiempo(t) end
	task.spawn(registrarRecord, jugador, t)
	task.spawn(guardar, jugador)
	sonido:FireClient(jugador, "Record")
	return "🥇 ¡Nuevo récord! " .. formatearTiempo(t)
end

lineaSalida.Touched:Connect(function(hit)
	local jugador = jugadorDe(hit)
	local stats = jugador and jugador:FindFirstChild("leaderstats")
	if not stats or stats.Etapa.Value ~= 0 or jugador:GetAttribute("InicioCarrera") then return end
	jugador:SetAttribute("TiempoFinal", nil)
	jugador:SetAttribute("InicioCarrera", workspace:GetServerTimeNow())
	sonido:FireClient(jugador, "Salida")
end)

task.spawn(function()
	while true do
		refrescarTablero()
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
	local datos = {
		Etapa = stats.Etapa.Value,
		Monedas = stats.Monedas.Value,
		Inventario = inventario,
		MejorTiempo = jugador:GetAttribute("MejorTiempo"),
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

local function aparecerEnCheckpoint(jugador, personaje)
	local stats = jugador:FindFirstChild("leaderstats")
	if not stats then return end
	local cp = checkpoints[stats.Etapa.Value]
	if not cp then return end
	personaje:WaitForChild("HumanoidRootPart")
	task.wait() -- deja que Roblox lo coloque primero
	local pos = cp.Position + Vector3.new(0, 4, 0)
	personaje:PivotTo(CFrame.lookAt(pos, pos + Vector3.zAxis))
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
	local recordValor = Instance.new("StringValue")
	recordValor.Name = "Récord"
	recordValor.Value = "--"
	recordValor.Parent = stats
	stats.Parent = jugador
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
				etapa.Value = math.clamp(tonumber(datos.Etapa) or 0, 0, CONFIG.ETAPAS)
				monedasValor.Value = tonumber(datos.Monedas) or 0
				local mejor = tonumber(datos.MejorTiempo)
				if mejor and mejor > 0 then
					jugador:SetAttribute("MejorTiempo", mejor)
					recordValor.Value = formatearTiempo(mejor)
					recordsSesion[jugador.UserId] = { Nombre = jugador.DisplayName, Tiempo = mejor }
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

-- Botón "Volver al inicio"
local ultimoReinicio = {}
reiniciar.OnServerEvent:Connect(function(jugador)
	local ahora = os.clock()
	if ultimoReinicio[jugador] and ahora - ultimoReinicio[jugador] < 3 then return end
	ultimoReinicio[jugador] = ahora
	local stats = jugador:FindFirstChild("leaderstats")
	if stats then stats.Etapa.Value = 0 end
	jugador:SetAttribute("InicioCarrera", nil)
	jugador:SetAttribute("TiempoFinal", nil)
	jugador:LoadCharacter()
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
	if not stats or not pase or pase.Id ~= "SaltarEtapa" then
		return Enum.ProductPurchaseDecision.NotProcessedYet
	end
	stats.Etapa.Value = math.min(stats.Etapa.Value + 1, CONFIG.ETAPAS - 1)
	-- Saltar una etapa no cuenta para los récords
	jugador:SetAttribute("InicioCarrera", nil)
	jugador:SetAttribute("TiempoFinal", nil)
	if jugador.Character then
		task.spawn(aparecerEnCheckpoint, jugador, jugador.Character)
	end
	sonido:FireClient(jugador, "Compra")
	notificar:FireClient(jugador, "⏭️ ¡Saltaste a la etapa " .. stats.Etapa.Value .. "!", true)
	task.spawn(guardar, jugador)
	return Enum.ProductPurchaseDecision.PurchaseGranted
end

print("✅ Obby Aventura construido con " .. CONFIG.ETAPAS .. " etapas")
